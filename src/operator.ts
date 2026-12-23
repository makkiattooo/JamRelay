import { selectPermissions, parsePolicy, parseTools } from './cli/permissions.js';
import { runningServer } from './cli/network-context.js';
import { historyCoverage } from './taste/history.js';
import { listSyncedConnections, syncStatus } from './taste/sync.js';
import { effectiveBaseUrl, localBaseUrl } from './config.js';
import { installationPaths } from './runtime/installation.js';
import { knownMessage, translator, currentLanguage } from './cli/i18n/index.js';
import { APP_VERSION } from './version.js';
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
import { createApplicationBackup, listApplicationBackups } from './runtime/backup.js';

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
      if (!value || !words.includes('--yes')) throw new Error('USAGE');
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
        output(JSON.stringify(restored, null, 2));
        return 0;
      } catch (error) {
        // Restore messages name the problem and contain no secrets.
        output(JSON.stringify({ error: 'RESTORE_FAILED', message: (error as Error).message }));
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
      output(JSON.stringify({ migrated: getDatabaseStatus() }));
      return 0;
    }
    if (group === 'upgrade' && action === 'check') {
      const pending = pendingMigrations(getDatabasePath());
      output(
        JSON.stringify(
          {
            version: APP_VERSION,
            database: getDatabasePath(),
            pending_migrations: pending,
            backup_before_migration: pending.length > 0,
            owner_secret_ok: (process.env.MCP_OAUTH_OWNER_SECRET?.length ?? 0) >= 32,
            encryption_key_ok:
              Buffer.from(process.env.TOKEN_ENCRYPTION_KEY ?? '', 'base64').length === 32,
          },
          null,
          2,
        ),
      );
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
        output(
          JSON.stringify({
            valid: false,
            problems: issues
              ? issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
              : [(error as Error).message],
          }),
        );
        return 1;
      }
      output(JSON.stringify({ valid: true }));
      return 0;
    }
    if (group === 'tools' && action === 'list') {
      const { TOOLS, TOOLSETS } = await import('./mcp/tool-manifest.js');
      const profile = (process.env.JAMRELAY_TOOLSET || 'essential') as keyof typeof TOOLSETS;
      output(
        JSON.stringify(
          [...new Set(TOOLSETS[profile] ?? TOOLSETS.essential)].map((name) => ({
            name,
            permission: TOOLS[name]!.permission,
            read_only: TOOLS[name]!.readOnly,
          })),
          null,
          2,
        ),
      );
      return 0;
    }
    initializeDatabase();
    let result: unknown;
    if (group === 'status') {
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
      else if (action === 'create')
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
        return `${entry.connection_id}: ${entry.plays}${entry.latest ? ` (${entry.latest})` : ''}${
          failed.length ? ` — ${failed.map((x: any) => `${x.source}: ${x.error}`).join(', ')}` : ''
        }`;
      });
      output(
        [
          'JamRelay',
          `${t('Version')}: ${status.version}${status.commit ? ` (${status.commit.slice(0, 7)})` : ''}`,
          `${t('Configuration')}: ${status.configuration}`,
          `${t('Runtime')}: ${status.runtime}`,
          `${t('Database')}: ${database.currentVersion} (${database.schemaState})`,
          `${t('Providers')}: ${status.providers_configured.join(', ') || t('none')}`,
          `${t('Recorded plays')}: ${history.join('\n  ') || t('none')}`,
        ].join('\n'),
      );
    } else output(JSON.stringify(result, null, json ? 0 : 2));
    return 0;
  } catch (error) {
    const code =
      error instanceof Error &&
      [
        'USAGE',
        'NOT_FOUND',
        'INVALID_PERMISSION',
        'INVALID_TOOL',
        'INVALID_CONNECTION',
        'CANCELLED',
        'INVALID_JOB_STATE',
        'INVALID_OR_UNCERTAIN_JOB_STATE',
        'SERVER_RUNNING',
      ].includes(error.message)
        ? error.message
        : 'OPERATOR_FAILED';
    output(
      JSON.stringify({
        error: code,
        message: (json ? (s: string) => s : knownMessage)(
          code === 'USAGE'
            ? 'Usage: operator status | connections list | clients list/show ID/permissions [set] ID/revoke ID | clients policy [set --permissions CSV --tools all/CSV] | jobs list/inspect/cancel/resume ID | diagnostics | backup create/list | backup restore NAME --yes | upgrade check | config validate | tools list | audit list | version [--json]'
            : code === 'SERVER_RUNNING'
              ? 'JamRelay is still running with this data. Stop it, then restore again.'
              : 'Operation failed; verify configuration and local file permissions. No secrets are printed.',
        ),
      }),
    );
    return code === 'USAGE' ? 2 : 1;
  } finally {
    closeDatabase();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = await runOperator(process.argv.slice(2));
