/**
 * Diagnostics. Nothing is changed unless `--fix` is given, and every fix is reported.
 * An optional feature that is not set up is information, not a fault.
 */
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { currentLanguage, knownMessage, translator } from '../cli/i18n/index.js';
import { emit } from '../cli/output.js';
import { green, red, yellow, dim } from '../cli/ui/term.js';
import { effectiveBaseUrl, localBaseUrl } from '../config.js';
import { APP_VERSION } from '../version.js';
import { installationPaths, runtimePath } from './installation.js';
import { assets, portOccupied, supportedNode, validateSettings, writable } from './setup.js';

export type Check = {
  level: 'ok' | 'info' | 'warning' | 'error';
  message: string;
  fix?: string;
};

const settingsFromEnvironment = () =>
  Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  );

async function runningServerAt(base: string) {
  const { runningServer } = await import('../cli/network-context.js');
  return runningServer(base).catch(() => null);
}

export async function diagnose(fix = false): Promise<Check[]> {
  const paths = installationPaths();
  const checks: Check[] = [];
  const add = (level: Check['level'], message: string, repair?: string) =>
    checks.push({ level, message, ...(repair ? { fix: repair } : {}) });

  if (!supportedNode()) add('error', 'Node.js >=22.13.0 is required.', 'Install a newer Node.js.');
  else add('ok', `Node.js ${process.versions.node}`);
  try {
    assets();
    add('ok', 'Program files are complete.');
  } catch {
    add('error', 'Runtime assets/migrations missing; reinstall the package.', 'jamrelay update');
  }
  if (!existsSync(paths.config) && process.env.TOKEN_ENCRYPTION_KEY)
    add('ok', 'Settings come from environment variables.');
  else if (!existsSync(paths.config))
    add(
      'warning',
      'No saved configuration; run jamrelay setup (environment-only deployments are supported).',
      'jamrelay setup',
    );
  else if (process.platform !== 'win32' && statSync(paths.config).mode & 0o077) {
    if (fix) {
      chmodSync(paths.config, 0o600);
      add('ok', 'Fixed: the configuration file is now readable only by its owner.');
    } else
      add('warning', 'The configuration file is readable by other users.', 'jamrelay doctor --fix');
  }

  try {
    const settings = settingsFromEnvironment();
    // An older, shorter owner secret keeps the server running, so it is not a failure.
    const secret = settings.MCP_OAUTH_OWNER_SECRET ?? '';
    const legacy =
      secret.length >= 16 &&
      secret.length < 32 &&
      existsSync(settings.MCP_OAUTH_STORE_PATH ?? join(paths.data, 'mcp-oauth.json'));
    const config = validateSettings(
      legacy ? { ...settings, MCP_OAUTH_OWNER_SECRET: secret.padEnd(32, '0') } : settings,
    );
    add('ok', 'Configuration is valid.');
    if (legacy)
      add('warning', 'The owner secret is shorter than 32 characters; replace it when convenient.');
    for (const directory of [settings.JAMRELAY_DATA_DIR!, dirname(settings.JAMRELAY_DB_PATH!)])
      if (!existsSync(directory) && fix) {
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        add('ok', `Fixed: created ${directory}.`);
      }
    writable(paths.config);
    for (const key of [
      'JAMRELAY_DATA_DIR',
      'JAMRELAY_DB_PATH',
      'PROVIDER_CREDENTIAL_STORE_PATH',
      'MCP_OAUTH_STORE_PATH',
      'MCP_OAUTH_CLIENTS_PATH',
    ])
      writable(settings[key]!);
    add('ok', 'Data directory and files are writable.');
    try {
      const space = await statfs(settings.JAMRELAY_DATA_DIR!);
      const free = space.bavail * space.bsize;
      if (free < 500_000_000)
        add('warning', `Only ${Math.round(free / 1e6)} MB of disk space is free.`, 'Free space.');
      else add('ok', `${(free / 1e9).toFixed(1)} GB of disk space free.`);
    } catch {
      add('info', 'Free disk space could not be read.');
    }

    const local = await runningServerAt(
      localBaseUrl({ ...process.env, PORT: String(config.PORT) }),
    );
    if (local?.version && local.version !== APP_VERSION)
      add(
        'warning',
        'Another version of JamRelay is running; restart it to use this one.',
        'jamrelay restart',
      );
    else if (local && local.status !== 'ok')
      add(
        'error',
        'JamRelay is running but reports a problem; see its log.',
        'jamrelay logs --errors',
      );
    else if (local) add('ok', 'The server answers and is healthy.');
    else {
      // A port below 1024 cannot be tried by an ordinary user; that says nothing about the settings.
      const occupied = await portOccupied(config.HOST, config.PORT).catch(() => undefined);
      if (occupied) add('warning', 'The port is used by another program, not by JamRelay.');
      else if (occupied === undefined)
        add('warning', 'This user cannot open the configured address and port.');
      else add('info', 'The server is not running.', 'jamrelay start');
    }

    const origin = new URL(effectiveBaseUrl(process.env));
    if (origin.protocol === 'https:') {
      if (config.TRUST_PROXY === 'false')
        add(
          'warning',
          'HTTPS origin: configure TRUST_PROXY for your trusted reverse proxy if TLS terminates there.',
          'jamrelay config set TRUST_PROXY 1',
        );
      // A server often cannot reach its own public name, so failure here is not a fault.
      const remote = await runningServerAt(origin.origin);
      if (remote?.status === 'ok') add('ok', `Public endpoint ${origin.origin} answers.`);
      else
        add(
          'info',
          `Public endpoint ${origin.origin} could not be checked from here.`,
          'jamrelay connectivity',
        );
    } else add('info', 'Only local access is configured.', 'jamrelay connectivity');

    if (!settings.MCP_OWNER_PASSWORD_HASH)
      add('info', 'No owner password; approvals use the owner secret.', 'jamrelay owner password');

    await databaseChecks(settings.JAMRELAY_DB_PATH!, add);
    await providerChecks(settings, add);
    backupChecks(settings.JAMRELAY_DATA_DIR!, add);
  } catch (error) {
    // Zod/OS errors can contain input values; never serialize them.
    add(
      'error',
      error instanceof Error && error.message.startsWith('Owner secret')
        ? error.message
        : 'Configuration/path/database validation failed. Check owner secret, encryption key, absolute storage paths, provider fields, public URL and file permissions.',
      'jamrelay config validate',
    );
  }
  return checks;
}

type Add = (level: Check['level'], message: string, fix?: string) => void;

async function databaseChecks(path: string, add: Add) {
  if (!existsSync(path))
    return add('warning', 'Database not initialized; run jamrelay setup.', 'jamrelay setup');
  const [{ openSqlite }, database] = await Promise.all([
    import('./sqlite.js'),
    import('../db/database.js'),
  ]);
  const db = openSqlite(path, { readOnly: true });
  try {
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
      return add('error', 'SQLite integrity check failed.', 'jamrelay backup list');
    add('ok', 'Database integrity is fine.');
    const applied = db
      .prepare('SELECT version, checksum FROM schema_migrations ORDER BY version')
      .all();
    for (const row of applied) {
      const file = runtimePath('db', 'migrations', String(row.version));
      if (
        !existsSync(file) ||
        !database
          .acceptedChecksums(String(row.version), readFileSync(file, 'utf8'))
          .includes(String(row.checksum))
      )
        add('error', `Applied migration mismatch: ${row.version}`, 'jamrelay update');
    }
    const latest = readdirSync(runtimePath('db', 'migrations'))
      .filter((s) => s.endsWith('.sql'))
      .sort()
      .at(-1);
    if (applied.at(-1)?.version !== latest)
      add(
        'warning',
        'Database migrations pending; start JamRelay to apply them.',
        'jamrelay restart',
      );
    else {
      if (
        db
          .prepare(
            "SELECT 1 FROM sync_state WHERE source='history' AND last_error IS NOT NULL LIMIT 1",
          )
          .get()
      )
        add(
          'warning',
          'The listening history cannot be updated; see jamrelay status.',
          'jamrelay history status',
        );
      const blocked = db
        .prepare('SELECT COUNT(*) n FROM rate_limit_state WHERE blocked_until>?')
        .get(Date.now()) as { n: number };
      if (blocked.n)
        add('info', 'Spotify is currently limiting some requests.', 'jamrelay connections inspect');
      const review = db.prepare("SELECT COUNT(*) n FROM jobs WHERE status='failed'").get() as {
        n: number;
      };
      if (review.n) add('info', `${review.n} background job(s) failed.`, 'jamrelay jobs list');
    }
  } finally {
    db.close();
  }
}

async function providerChecks(settings: Record<string, string>, add: Add) {
  if (!settings.SPOTIFY_CLIENT_ID)
    return add(
      'info',
      'SPOTIFY optional provider is not configured.',
      'jamrelay connect provider spotify',
    );
  const redirect = settings.SPOTIFY_REDIRECT_URI;
  if (redirect) {
    const expected = new URL(effectiveBaseUrl(process.env)).origin;
    if (new URL(redirect).origin !== expected)
      add(
        'warning',
        'The Spotify redirect URI does not use the public address.',
        'jamrelay connect provider spotify',
      );
  }
  if (!existsSync(settings.PROVIDER_CREDENTIAL_STORE_PATH!))
    return add(
      'warning',
      'Spotify is configured but not authorized yet.',
      'jamrelay connect provider spotify',
    );
  const { EncryptedCredentialStore } = await import('../providers/credential-store.js');
  const records = await new EncryptedCredentialStore(
    settings.PROVIDER_CREDENTIAL_STORE_PATH!,
  ).list();
  const accounts = records.filter((record) => record.connectionId.startsWith('spotify'));
  if (accounts.length) {
    add('ok', 'A Spotify account is connected.');
    await scopeChecks(settings.PROVIDER_CREDENTIAL_STORE_PATH!, accounts, add);
  } else
    add(
      'warning',
      'Spotify is configured but not authorized yet.',
      'jamrelay connect provider spotify',
    );
}

/** Permissions Spotify did not grant only limit single features, so this is information. */
async function scopeChecks(path: string, accounts: { connectionId: string }[], add: Add) {
  const [{ EncryptedCredentialStore }, { SPOTIFY_SCOPES }] = await Promise.all([
    import('../providers/credential-store.js'),
    import('../spotify/scopes.js'),
  ]);
  const store = new EncryptedCredentialStore(path);
  for (const { connectionId } of accounts) {
    const granted = ((await store.load(connectionId)) as { scope?: string } | null)?.scope;
    if (!granted) continue;
    const missing = SPOTIFY_SCOPES.filter((scope) => !granted.split(' ').includes(scope));
    if (missing.length)
      add(
        'info',
        `Optional Spotify permissions are not granted: ${missing.join(', ')}.`,
        'jamrelay connect provider spotify',
      );
  }
}

function backupChecks(data: string, add: Add) {
  const directory = join(data, 'backups');
  const newest = existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => statSync(join(directory, entry.name)).mtimeMs)
        .sort((a, b) => b - a)[0]
    : undefined;
  if (!newest) return add('info', 'No backup exists yet.', 'jamrelay backup create');
  const days = Math.floor((Date.now() - newest) / 86_400_000);
  add(
    days > 30 ? 'info' : 'ok',
    `Newest backup is ${days} day(s) old.`,
    days > 30 ? 'jamrelay backup create' : undefined,
  );
}

export async function doctor(fix = false, json = false) {
  const checks = await diagnose(fix);
  const errors = checks.filter((c) => c.level === 'error').map((c) => c.message);
  const warnings = checks.filter((c) => c.level === 'warning').map((c) => c.message);
  const configuration = installationPaths().config;
  const t = translator(currentLanguage());
  if (json)
    console.log(
      JSON.stringify({ configuration, errors, warnings, ok: errors.length === 0, checks }, null, 2),
    );
  else {
    const mark = { ok: green('✓'), info: dim('·'), warning: yellow('!'), error: red('✗') };
    const lines = checks.map(
      (c) =>
        `${mark[c.level]} ${knownMessage(c.message)}${c.fix && c.level !== 'ok' ? `\n    ${dim(`→ ${knownMessage(c.fix)}`)}` : ''}`,
    );
    console.log(
      `${t('Configuration')}: ${configuration}\n\n${lines.join('\n')}\n\n${t('Errors')}: ${errors.length}  ${t('Warnings')}: ${warnings.length}\n${t('State')}: ${t(errors.length ? 'Needs attention: critical problems' : warnings.length ? 'Working, with warnings' : 'Healthy')}`,
    );
  }
  return errors.length ? 1 : 0;
}

/** Exit code 0 only when the server is ready to answer. */
export async function health() {
  const server =
    (await runningServerAt(localBaseUrl())) ??
    (await runningServerAt(effectiveBaseUrl(process.env)));
  const healthy = server?.status === 'ok';
  emit({ healthy, version: server?.version ?? null }, () =>
    healthy
      ? `✓ Healthy (JamRelay ${server!.version}).`
      : '✗ The server is not healthy or not running.',
  );
  return healthy ? 0 : 1;
}
