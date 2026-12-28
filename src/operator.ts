import { selectPermissions, parsePolicy, parseTools } from './cli/permissions.js';
import { runningServer } from './cli/network-context.js';
import {
  ANALYTICS_GROUPS,
  listeningReport,
  type AnalyticsGroup,
  type AnalyticsSource,
} from './analytics/report.js';
import { importSpotifyFile, importCoverage } from './analytics/import.js';
import { historyCoverage } from './taste/history.js';
import { listSyncedConnections, syncStatus } from './taste/sync.js';
import { effectiveBaseUrl, localBaseUrl } from './config.js';
import { effectiveSettings, installationPaths } from './runtime/installation.js';
import { knownMessage, translator, currentLanguage } from './cli/i18n/index.js';
import { APP_VERSION } from './version.js';
import { formatTime } from './cli/format.js';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  initializeDatabase,
  closeDatabase,
  getDatabase,
  getDatabasePath,
  getDatabaseStatus,
  getExpectedSchemaVersion,
  pendingMigrations,
} from './db/database.js';
import { listJobs, getJob, cancelJob, resumeJob, listStateDiagnostics } from './db/jobs.js';
import { McpOAuthStore } from './mcp/oauth.js';
import { listAudit } from './db/audit.js';
import { EncryptedCredentialStore } from './providers/credential-store.js';
import {
  createApplicationBackup,
  listApplicationBackups,
  verifyApplicationBackup,
} from './runtime/backup.js';
import { formatAnalytics } from './cli/analytics.js';
import { describe } from './cli/output.js';
import { readSettings } from './runtime/installation.js';

// Never serialize user job payloads, OAuth records or arbitrary metadata to the terminal.
const safeJob = (job: any) =>
  job && {
    id: job.id,
    type: job.type,
    status: job.status,
    provider: job.provider,
    connection_id: job.connectionId,
    attempts: job.attempts,
    max_attempts: job.maxAttempts,
    run_after: job.runAfter,
    commit_state: job.commitState,
    manual_review: Boolean(job.manualReview || job.payload?.manual_review),
    last_error_code: job.lastErrorCode,
    counts: job.counts,
  };
const SECRET = /(SECRET|TOKEN|PASSWORD|KEY)(?!.*(PATH|ID)$)/;
const masked = (key: string, value: string) => (SECRET.test(key) && value ? '••••••' : value);
/** Settings a user may read or change. */
const SETTING =
  /^(SPOTIFY_|SOUNDCLOUD_|APPLE_MUSIC_|YOUTUBE_|MCP_|JAMRELAY_|TOKEN_ENCRYPTION_KEY$|PROVIDER_CREDENTIAL_STORE_PATH$|HOST$|PORT$|PUBLIC_BASE_URL$|TRUST_PROXY$|LOG_LEVEL$|ALTERNATE_TRACK_RESOLVER_)/;

async function configuration(action: string, key: string | undefined, value: string | undefined) {
  const path = installationPaths().config;
  const saved = readSettings(path);
  const effective = (name: string) => process.env[name] ?? saved[name] ?? '';
  if (action === 'show') {
    const names = [...new Set([...Object.keys(saved), ...Object.keys(process.env)])]
      .filter((name) => SETTING.test(name))
      .sort();
    return {
      file: path,
      settings: Object.fromEntries(names.map((name) => [name, masked(name, effective(name))])),
    };
  }
  if (!key || !SETTING.test(key)) throw new Error('UNKNOWN_SETTING');
  if (action === 'get') {
    if (SECRET.test(key)) throw new Error('SECRET_SETTING');
    return { key, value: effective(key) };
  }
  if (value === undefined) throw new Error('USAGE');
  if (/^(TOKEN_ENCRYPTION_KEY|MCP_OWNER_PASSWORD_HASH|JAMRELAY_INSTALL_MODE)$/.test(key))
    throw new Error('PROTECTED_SETTING');
  const next = { ...saved, [key]: value };
  if (value === '') delete next[key];
  const { validateSettings } = await import('./runtime/setup.js');
  try {
    validateSettings(effectiveSettings(next));
  } catch (error) {
    const issues = (error as { issues?: Array<{ path: unknown[]; message: string }> }).issues;
    throw Object.assign(new Error('INVALID_SETTING'), {
      detail: issues
        ? issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
        : (error as Error).message,
    });
  }
  const overridden = process.env[key] !== undefined && process.env[key] !== saved[key];
  const { applySettings } = await import('./runtime/apply.js');
  const applied = await applySettings(path, next, { [key]: value });
  return {
    key,
    value: masked(key, value),
    result: applied === 'saved' ? 'saved' : 'saved; the server is restarting with the new value',
    ...(overridden
      ? { warning: 'This value is also set in the environment, which takes precedence.' }
      : {}),
  };
}

/** What each connected account may do, and what Spotify currently refuses. */
async function inspectConnections(credentialPath: string, id?: string) {
  const store = new EncryptedCredentialStore(credentialPath);
  const records = (await store.list()).filter((record) => !id || record.connectionId === id);
  if (id && !records.length) throw new Error('NOT_FOUND');
  const { SPOTIFY_SCOPES } = await import('./spotify/scopes.js');
  return Promise.all(
    records.map(async (record) => {
      const spotify = record.connectionId.startsWith('spotify');
      const credential = (await store.load(record.connectionId)) as { scope?: string } | null;
      const granted = credential?.scope?.split(' ').filter(Boolean);
      const missing = granted && SPOTIFY_SCOPES.filter((scope) => !granted.includes(scope));
      const limits = getDatabase()
        .prepare(
          'SELECT scope, blocked_until FROM rate_limit_state WHERE connection_id=? AND blocked_until>?',
        )
        .all(record.connectionId, Date.now()) as Array<{ scope: string; blocked_until: number }>;
      return {
        connection_id: record.connectionId,
        authorized_at: new Date(record.createdAt).toISOString(),
        last_token_refresh: new Date(record.updatedAt).toISOString(),
        ...(spotify
          ? {
              missing_permissions: missing
                ? missing.length
                  ? missing
                  : 'none'
                : 'unknown until the next token refresh',
              ...(missing?.length
                ? { fix: 'Run jamrelay connect provider spotify and authorize again.' }
                : {}),
            }
          : {}),
        rate_limits: limits.map((limit) => ({
          area: limit.scope,
          blocked_until: new Date(limit.blocked_until).toISOString(),
        })),
      };
    }),
  );
}

export async function runOperator(
  args: string[],
  output: (s: string) => void = console.log,
): Promise<number> {
  const json = args.includes('--json');
  const words = args.filter((x) => x !== '--json');
  // `jamrelay restore NAME` is shorthand for `jamrelay backup restore NAME`.
  const [group, action, value] = words[0] === 'restore' ? ['backup', ...words] : words;
  const dataDir = resolve(process.env.JAMRELAY_DATA_DIR?.trim() || 'data');
  const oauthPath = process.env.MCP_OAUTH_STORE_PATH || join(dataDir, 'mcp-oauth.json');
  const credentialPath =
    process.env.PROVIDER_CREDENTIAL_STORE_PATH || join(dataDir, 'provider-credentials.json');
  try {
    // Restore replaces the database, so it must run before anything opens it.
    if (group === 'backup' && action === 'restore') {
      if (!value) throw new Error('USAGE');
      if (words.includes('--dry-run') || !words.includes('--yes')) {
        const preview = await verifyApplicationBackup(
          resolve(dataDir, 'backups', value),
          getExpectedSchemaVersion(),
        );
        output(json ? JSON.stringify(preview) : describe(preview));
        if (words.includes('--dry-run')) return preview.restorable ? 0 : 1;
        if (!preview.restorable) return 1;
        const { isInteractive } = await import('./cli/ui/term.js');
        if (!isInteractive()) throw new Error('CONFIRMATION_REQUIRED');
        const { promptConfirm } = await import('./cli/tui.js');
        if (
          !(await promptConfirm(
            'Replace the current data with this backup? The current data is saved first.',
            'Yes, restore',
            'No',
            false,
          ))
        )
          throw new Error('CANCELLED');
      }
      const { lockInstallation } = await import('./runtime/installation.js');
      const { restoreApplicationBackup } = await import('./runtime/backup.js');
      // After a crash the old lock needs up to 30 seconds to expire, exactly when restore is needed.
      const unlock = await lockInstallation(installationPaths().config, 40_000).catch(() => {
        throw new Error('SERVER_RUNNING');
      });
      try {
        const base = join(dataDir, 'backups');
        const restored = await restoreApplicationBackup({
          backupDir: resolve(base, value),
          databasePath: getDatabasePath(),
          files: [
            { name: 'provider-credentials.json', path: credentialPath },
            { name: 'mcp-oauth.json', path: oauthPath },
            {
              name: 'mcp-oauth-clients.json',
              path: process.env.MCP_OAUTH_CLIENTS_PATH || join(dataDir, 'mcp-oauth-clients.json'),
            },
          ],
          latestMigration: getExpectedSchemaVersion(),
          safetyDir: join(base, `pre-restore-${new Date().toISOString().replace(/[.:]/g, '-')}`),
        });
        output(json ? JSON.stringify(restored) : describe(restored));
        return 0;
      } catch (error) {
        // Restore messages name the problem and contain no secrets.
        const failed = { error: 'RESTORE_FAILED', message: (error as Error).message };
        if (json) output(JSON.stringify(failed));
        else console.error(`✗ ${knownMessage(failed.message)}`);
        return 1;
      } finally {
        unlock();
      }
    }
    // Used by the updater: applies migrations and state upgrades, then exits.
    if (group === 'migrate') {
      const { getConfig } = await import('./config.js');
      const { prepareUpgrade } = await import('./runtime/upgrade.js');
      const config = getConfig();
      await prepareUpgrade(config, { info() {}, warn() {} });
      initializeDatabase({ dataDir: config.JAMRELAY_DATA_DIR, dbPath: config.JAMRELAY_DB_PATH });
      const migrated = { migrated: getDatabaseStatus() };
      output(json ? JSON.stringify(migrated) : describe(migrated));
      return 0;
    }
    if (group === 'upgrade' && action === 'check') {
      const pending = pendingMigrations(getDatabasePath());
      const upgrade = {
        version: APP_VERSION,
        database: getDatabasePath(),
        pending_migrations: pending,
        backup_before_migration: pending.length > 0,
        owner_secret_ok: (process.env.MCP_OAUTH_OWNER_SECRET?.length ?? 0) >= 32,
        encryption_key_ok:
          Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64').length === 32,
      };
      output(json ? JSON.stringify(upgrade) : describe(upgrade));
      return 0;
    }
    if (group === 'version') {
      output(APP_VERSION);
      return 0;
    }
    if (group === 'config' && action === 'validate') {
      const { validateSettings } = await import('./runtime/setup.js');
      try {
        validateSettings(process.env as Record<string, string>);
      } catch (error) {
        const issues = (error as { issues?: Array<{ path: unknown[]; message: string }> }).issues;
        const invalid = {
          valid: false,
          problems: issues
            ? issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            : [(error as Error).message],
        };
        output(
          json
            ? JSON.stringify(invalid)
            : knownMessage(
                `✗ The configuration is not valid:\n${invalid.problems.map((p) => `  ${p}`).join('\n')}`,
              ),
        );
        return 1;
      }
      output(
        json ? JSON.stringify({ valid: true }) : knownMessage('✓ The configuration is valid.'),
      );
      return 0;
    }
    if (group === 'tools' && action === 'list') {
      const { TOOLS, TOOLSETS } = await import('./mcp/tool-manifest.js');
      const profile = (process.env.JAMRELAY_TOOLSET || 'all') as keyof typeof TOOLSETS;
      const tools = [...new Set(TOOLSETS[profile] ?? TOOLSETS.all)].map((name) => ({
        name,
        permission: TOOLS[name]!.permission,
        read_only: TOOLS[name]!.readOnly,
      }));
      output(json ? JSON.stringify(tools) : describe(tools));
      return 0;
    }
    if (group === 'config' && ['show', 'get', 'set'].includes(action!)) {
      const result = await configuration(action!, value, words[3]);
      // A single value prints bare so that scripts can use it directly.
      output(
        json
          ? JSON.stringify(result)
          : action === 'get'
            ? String((result as { value: string }).value)
            : describe(result),
      );
      return 0;
    }
    initializeDatabase();
    let result: unknown;
    if (group === 'connections' && action === 'inspect')
      result = await inspectConnections(credentialPath, value);
    else if (group === 'history' && action === 'analytics') {
      const connectionId = value ?? 'spotify-default';
      const by = words[3] ?? 'track',
        rawDays = words[4] ?? '0',
        zone = words[5] ?? process.env.JAMRELAY_ANALYTICS_TIME_ZONE ?? 'UTC',
        source = words[6] ?? 'combined',
        sort = words[7] ?? 'plays';
      const days = Number(rawDays);
      if (
        !ANALYTICS_GROUPS.includes(by as AnalyticsGroup) ||
        !Number.isInteger(days) ||
        days < 0 ||
        days > 36500 ||
        !['combined', 'history', 'imported'].includes(source) ||
        !['plays', 'time'].includes(sort) ||
        words.length > 8
      )
        throw new Error('USAGE');
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
      } catch {
        throw new Error('USAGE');
      }
      const report = listeningReport({
        connectionId,
        group: by as AnalyticsGroup,
        since: days ? Date.now() - days * 86400000 : undefined,
        timeZone: zone,
        source: source as AnalyticsSource,
        sort: sort as 'plays' | 'time',
      });
      output(json ? JSON.stringify(report) : formatAnalytics(report));
      return 0;
    } else if (group === 'history' && action === 'import') {
      const path = words[3];
      if (!value || !path) throw new Error('USAGE');
      const dryRun = args.includes('--dry-run');
      if (!dryRun && !args.includes('--yes')) throw new Error('CONFIRMATION_REQUIRED');
      result = importSpotifyFile(value, path, dryRun, args.includes('--authoritative'));
    } else if (group === 'history' && action === 'status')
      result = listSyncedConnections().map((connectionId) => ({
        connection_id: connectionId,
        ...historyCoverage(connectionId),
        imported: importCoverage(connectionId),
        sources: syncStatus(connectionId),
      }));
    else if (group === 'cache' && action === 'status') {
      const row = getDatabase()
        .prepare(
          'SELECT COUNT(*) entries, COALESCE(SUM(expires_at<=?),0) expired, COALESCE(SUM(LENGTH(payload)),0) bytes, MIN(fetched_at) oldest FROM catalog_cache',
        )
        .get(Date.now()) as {
        entries: number;
        expired: number;
        bytes: number;
        oldest: number | null;
      };
      result = { ...row, oldest: row.oldest ? new Date(row.oldest).toISOString() : null };
    } else if (group === 'status') {
      // The public address may be unreachable from here while the server itself is fine.
      const server =
        (await runningServer(localBaseUrl())) ??
        (await runningServer(effectiveBaseUrl(process.env)).catch(() => null));
      result = {
        version: APP_VERSION,
        commit: process.env.JAMRELAY_COMMIT ?? null,
        configuration: installationPaths().config,
        runtime: !server
          ? 'not reachable in this network context'
          : server.version !== APP_VERSION
            ? `running version ${server.version}; restart to use ${APP_VERSION}`
            : server.status === 'ok' && server.schemaState === 'current'
              ? 'reachable'
              : 'unhealthy',
        database: getDatabaseStatus(),
        providers_configured: ['SPOTIFY_CLIENT_ID']
          .filter((k) => Boolean(process.env[k]))
          .map((k) => k.split('_CLIENT_ID')[0]!.toLowerCase()),
        history: listSyncedConnections().map((connectionId) => ({
          connection_id: connectionId,
          ...historyCoverage(connectionId),
          sources: syncStatus(connectionId),
        })),
      };
    } else if (group === 'diagnostics') result = listStateDiagnostics();
    else if (group === 'audit' && action === 'list') result = listAudit(Number(value) || 100);
    else if (group === 'connections' && action === 'list') {
      const records = await new EncryptedCredentialStore(credentialPath).list();
      result = records.map((r) => ({
        connection_id: r.connectionId,
        created_at: r.createdAt,
        updated_at: r.updatedAt,
      }));
    } else if (group === 'clients') {
      const store = new McpOAuthStore(oauthPath);
      if (action === 'list' || action === 'show') {
        let statics: any = [];
        try {
          const raw = JSON.parse(
            await readFile(
              process.env.MCP_OAUTH_CLIENTS_PATH || join(dataDir, 'mcp-oauth-clients.json'),
              'utf8',
            ),
          );
          statics = Array.isArray(raw) ? raw : raw.clients;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        }
        result = {
          clients: [
            ...(await store.listClients()),
            ...(process.env.MCP_API_KEY
              ? [{ clientId: 'api-key', clientName: 'Legacy shared API key', source: 'local' }]
              : []),
            ...statics.map((c: any) => ({
              clientId: c.clientId,
              clientName: c.clientName,
              source: 'static',
            })),
          ],
          grants: (await store.listGrants()).map((g) => ({
            ...g,
            revoked: Boolean(
              g.revokedAt ||
              getDatabase()
                .prepare(
                  'SELECT 1 FROM operator_client_revocations WHERE client_id=? AND revoked_at>=?',
                )
                .get(g.clientId, g.updatedAt),
            ),
          })),
        };
        const summary = result as { clients: any[]; grants: any[] };
        summary.clients = await Promise.all(
          summary.clients
            .filter((c) => action !== 'show' || c.clientId === value)
            .map(async (c) => {
              const grant = summary.grants.find((g) => g.clientId === c.clientId);
              const authenticated = await store.authenticationEvidence(c.clientId);
              const discovery = getDatabase()
                .prepare(
                  'SELECT verified_at, tool_count FROM mcp_client_discovery WHERE client_id=?',
                )
                .get(c.clientId) as { verified_at: number; tool_count: number } | undefined;
              return {
                ...c,
                grant,
                authenticated,
                discovery: discovery ?? null,
                verified: Boolean(
                  authenticated &&
                  grant &&
                  !grant.revoked &&
                  discovery &&
                  discovery.verified_at >= grant.updatedAt,
                ),
              };
            }),
        );
        if (
          action === 'show' &&
          !summary.clients.length &&
          !summary.grants.some((g) => g.clientId === value)
        )
          throw new Error('NOT_FOUND');
        if (action === 'show') summary.grants = summary.grants.filter((g) => g.clientId === value);
      } else if (action === 'policy') {
        if (value === 'set') {
          const scopes = words.indexOf('--permissions');
          const tools = words.indexOf('--tools');
          if (scopes < 0 || words[scopes + 1] === undefined) throw new Error('USAGE');
          await store.setDefaults(
            parsePolicy(words[scopes + 1], tools < 0 ? undefined : words[tools + 1]),
          );
        }
        result = {
          defaults: await store.defaults(),
          effect:
            'Initial consent defaults only. Existing grants are unchanged; every new connection still requires owner approval.',
        };
      } else if (action === 'permissions') {
        const editing = value === 'set';
        const clientId = editing ? words[3] : value;
        if (!clientId) throw new Error('USAGE');
        const grant = await store.getGrant(clientId);
        if (!grant || grant.revokedAt) throw new Error('NOT_FOUND');
        if (!editing) result = grant;
        else {
          const flag = (name: string) => {
            const index = words.indexOf(name);
            return index < 0 ? undefined : words[index + 1];
          };
          const records = await new EncryptedCredentialStore(credentialPath).list();
          const accounts = [
            ...new Set([...grant.connectionIds, ...records.map((r) => r.connectionId)]),
          ];
          let change;
          if (
            flag('--permissions') !== undefined ||
            flag('--connections') !== undefined ||
            flag('--tools') !== undefined
          ) {
            change = {
              ...parsePolicy(flag('--permissions') ?? grant.permissions.join(',')),
              connectionIds:
                flag('--connections') === undefined
                  ? grant.connectionIds
                  : flag('--connections')!.split(',').filter(Boolean),
              tools: flag('--tools') === undefined ? grant.tools : parseTools(flag('--tools')!),
            };
          } else {
            if (!process.stdin.isTTY) throw new Error('USAGE');
            change = await selectPermissions(
              grant.permissions,
              accounts,
              grant.connectionIds,
              grant.tools,
            );
          }
          if (change.connectionIds.some((id) => !accounts.includes(id)))
            throw new Error('INVALID_CONNECTION');
          await store.updateGrant(clientId, change.connectionIds, change.permissions, change.tools);
          result = {
            grant: await store.getGrant(clientId),
            effect:
              'Effective immediately for existing tokens and queued work. Refresh the client tool list; no server restart or new login is required.',
          };
        }
      } else if (action === 'revoke' && value) {
        await store.revokeGrant(value);
        getDatabase()
          .prepare(
            'INSERT INTO operator_client_revocations VALUES (?,?) ON CONFLICT(client_id) DO UPDATE SET revoked_at=excluded.revoked_at',
          )
          .run(value, Date.now());
        result = { revoked: true, client_id: value };
      } else throw new Error('USAGE');
    } else if (group === 'jobs') {
      if (action === 'list') result = listJobs().map(safeJob);
      else {
        const id = Number(value);
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error('USAGE');
        const job = getJob(id);
        if (!job) throw new Error('NOT_FOUND');
        if (action === 'inspect') result = safeJob(job);
        else if (action === 'cancel') {
          if (!cancelJob(id)) throw new Error('INVALID_JOB_STATE');
          result = safeJob(getJob(id));
        } else if (action === 'resume') {
          if (!resumeJob(id)) throw new Error('INVALID_OR_UNCERTAIN_JOB_STATE');
          result = safeJob(getJob(id));
        } else throw new Error('USAGE');
      }
    } else if (group === 'backup') {
      const base = join(dataDir, 'backups');
      if (action === 'list') result = await listApplicationBackups(base);
      else if (action === 'inspect' || action === 'verify') {
        const name = value ?? (await listApplicationBackups(base))[0]?.name;
        if (!name || (action === 'inspect' && !value))
          throw new Error(name ? 'USAGE' : 'NOT_FOUND');
        const report = await verifyApplicationBackup(
          resolve(base, name),
          getExpectedSchemaVersion(),
        );
        output(json ? JSON.stringify(report) : describe(report));
        return report.restorable ? 0 : 1;
      } else if (action === 'create')
        result = await createApplicationBackup({
          databasePath: getDatabasePath(),
          outputDir: join(base, new Date().toISOString().replace(/[.:]/g, '-')),
          credentialFiles: [
            { name: 'provider-credentials.json', path: credentialPath },
            { name: 'mcp-oauth.json', path: oauthPath },
            {
              name: 'mcp-oauth-clients.json',
              path: process.env.MCP_OAUTH_CLIENTS_PATH || join(dataDir, 'mcp-oauth-clients.json'),
            },
          ],
        });
      else throw new Error('USAGE');
    } else throw new Error('USAGE');
    if (!json && group === 'status') {
      const t = translator(currentLanguage());
      const status = result as any;
      const { database } = status;
      const history = status.history.map((entry: any) => {
        const failed = entry.sources.filter((source: any) => source.error);
        const latest = entry.latest ? ` (${formatTime(entry.latest)})` : '';
        const problems = failed.map(
          (x: any) => `\n    ! ${x.source}: ${knownMessage(x.error, currentLanguage())}`,
        );
        return `${entry.connection_id}: ${entry.plays}${latest}${problems.join('')}`;
      });
      output(
        [
          'JamRelay',
          `${t('Version')}: ${status.version}${status.commit ? ` (${status.commit.slice(0, 7)})` : ''}`,
          `${t('Configuration')}: ${status.configuration}`,
          `${t('Runtime')}: ${knownMessage(status.runtime)}`,
          `${t('Database')}: ${database.currentVersion} (${database.schemaState})`,
          `${t('Providers')}: ${status.providers_configured.join(', ') || t('none')}`,
          `${t('Recorded plays')}: ${history.join('\n  ') || t('none')}`,
        ].join('\n'),
      );
    } else
      output(
        json
          ? JSON.stringify(result)
          : Array.isArray(result) && !result.length
            ? knownMessage('Nothing to show.')
            : describe(result),
      );
    return 0;
  } catch (error) {
    const messages: Record<string, string> = {
      USAGE: `Wrong arguments. Run jamrelay help ${words[0]} for the syntax.`,
      NOT_FOUND: 'Nothing with that name or ID exists. List the available ones first.',
      INVALID_PERMISSION: 'Unknown permission name.',
      INVALID_TOOL: 'Unknown tool name. See jamrelay tools list.',
      INVALID_CONNECTION: 'Unknown connection ID. See jamrelay connections list.',
      CANCELLED: 'Cancelled. Nothing was changed.',
      INVALID_JOB_STATE: 'This job cannot be cancelled in its current state.',
      INVALID_OR_UNCERTAIN_JOB_STATE:
        'This job cannot be resumed: it is finished or its outcome needs a manual check.',
      SERVER_RUNNING: 'JamRelay is still running with this data. Stop it, then restore again.',
      UNKNOWN_SETTING: 'Unknown setting. See jamrelay config show.',
      SECRET_SETTING: 'This setting is a secret and is never printed.',
      PROTECTED_SETTING:
        'This setting is managed by JamRelay. Use jamrelay setup or jamrelay owner password.',
      INVALID_IMPORT: 'The file must contain a Spotify extended streaming history JSON array.',
      INVALID_IMPORT_FILE: 'Choose a JSON file smaller than 128 MiB.',
      INVALID_IMPORT_ACCOUNT: 'Choose an existing Spotify connection.',
      INVALID_SETTING: `The value is not accepted: ${(error as { detail?: string }).detail}. Nothing was changed.`,
      CONFIRMATION_REQUIRED: 'Nothing was changed. Run again with --yes to confirm.',
    };
    const code =
      error instanceof Error && Object.hasOwn(messages, error.message)
        ? error.message
        : 'OPERATOR_FAILED';
    const message =
      messages[code] ??
      'The command failed. Check the configuration and file permissions (jamrelay doctor). No secrets are printed.';
    if (json) output(JSON.stringify({ error: code, message }));
    else console.error(`✗ ${knownMessage(message)}`);
    return code === 'USAGE' ? 2 : 1;
  } finally {
    closeDatabase();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = await runOperator(process.argv.slice(2));
