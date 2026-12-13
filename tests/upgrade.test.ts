import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getConfig } from '../src/config.js';
import { closeDatabase, initializeDatabase, pendingMigrations } from '../src/db/database.js';
import { McpOAuthStore } from '../src/mcp/oauth.js';
import { EncryptedCredentialStore } from '../src/providers/credential-store.js';
import { restoreApplicationBackup, createApplicationBackup } from '../src/runtime/backup.js';
import { prepareUpgrade } from '../src/runtime/upgrade.js';
import { TokenStore } from '../src/spotify/token-store.js';

const logger = { info() {}, warn() {} };
let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'jamrelay-upgrade-'));
});
afterEach(async () => {
  closeDatabase();
  await rm(directory, { recursive: true, force: true });
});
const config = (key: string) =>
  getConfig({
    PUBLIC_BASE_URL: 'http://127.0.0.1:5267',
    TOKEN_ENCRYPTION_KEY: key,
    JAMRELAY_DATA_DIR: directory,
    PROVIDER_CREDENTIAL_STORE_PATH: join(directory, 'provider-credentials.json'),
    MCP_OAUTH_STORE_PATH: join(directory, 'mcp-oauth.json'),
    MCP_OAUTH_CLIENTS_PATH: join(directory, 'mcp-oauth-clients.json'),
  });
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

describe('upgrading a 1.0/1.1 installation', () => {
  it('keeps the Spotify account and the client authorizations', async () => {
    const key = randomBytes(32).toString('base64');
    const cfg = config(key);
    const token = { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 1000 };
    await new TokenStore(join(directory, 'spotify-token.json'), key).save(token);
    const later = Date.now() + 60_000;
    await writeFile(
      cfg.MCP_OAUTH_STORE_PATH,
      JSON.stringify({
        access: { [hash('old-access')]: { clientId: 'claude', expiresAt: later } },
        refresh: { [hash('old-refresh')]: { clientId: 'claude', expiresAt: later } },
      }),
    );

    await prepareUpgrade(cfg, logger);
    await prepareUpgrade(cfg, logger); // idempotent

    const credentials = new EncryptedCredentialStore(cfg.PROVIDER_CREDENTIAL_STORE_PATH, key);
    expect(await credentials.load('spotify-default')).toEqual(token);
    const store = new McpOAuthStore(cfg.MCP_OAUTH_STORE_PATH);
    expect(await store.accessPolicy('old-access')).toMatchObject({
      connectionIds: ['spotify-default'],
    });
    expect(await store.useRefresh('old-refresh', 'claude')).toBeDefined();
    // The previous release can still be started: its files are untouched.
    expect(await readdir(directory)).toContain('spotify-token.json');
  });

  it('never re-grants a client in a store that already uses grants', async () => {
    const cfg = config(randomBytes(32).toString('base64'));
    await writeFile(
      cfg.MCP_OAUTH_STORE_PATH,
      JSON.stringify({
        grants: {},
        refresh: { x: { clientId: 'revoked', expiresAt: Date.now() + 9999 } },
      }),
    );
    await prepareUpgrade(cfg, logger);
    expect(await new McpOAuthStore(cfg.MCP_OAUTH_STORE_PATH).listGrants()).toEqual([]);
  });
});

describe('schema upgrades and recovery', () => {
  const migrations = async (eol: string) => {
    const path = join(directory, `migrations-${eol.length}`);
    await import('node:fs/promises').then((fs) => fs.mkdir(path, { recursive: true }));
    await writeFile(join(path, '0001_marker.sql'), `CREATE TABLE marker (id INTEGER);${eol}`);
    return path;
  };

  it('accepts a database created with other line endings', async () => {
    for (const [first, second] of [
      ['\r\n', '\n'],
      ['\n', '\r\n'],
    ]) {
      const dbPath = join(directory, `eol-${first!.length}.db`);
      initializeDatabase({ dbPath, migrationsDir: await migrations(first!) });
      closeDatabase();
      initializeDatabase({ dbPath, migrationsDir: await migrations(second!) });
      expect(pendingMigrations(dbPath, await migrations(second!))).toEqual([]);
      closeDatabase();
    }
  });

  it('restores a backup and keeps the replaced state', async () => {
    const databasePath = join(directory, 'jamrelay.db');
    const credentials = join(directory, 'provider-credentials.json');
    const db = initializeDatabase({ dbPath: databasePath });
    db.exec('CREATE TABLE probe (value TEXT)');
    db.exec("INSERT INTO probe VALUES ('before')");
    closeDatabase();
    await writeFile(credentials, 'original');
    const files = [{ name: 'provider-credentials.json', path: credentials }];
    const backupDir = join(directory, 'backups', 'one');
    await createApplicationBackup({ databasePath, outputDir: backupDir, credentialFiles: files });

    initializeDatabase({ dbPath: databasePath }).exec("UPDATE probe SET value='after'");
    closeDatabase();
    await writeFile(credentials, 'changed');
    const safetyDir = join(directory, 'backups', 'safety');
    await restoreApplicationBackup({
      backupDir,
      databasePath,
      files,
      safetyDir,
      latestMigration: '9999',
    });

    const restored = initializeDatabase({ dbPath: databasePath });
    expect(restored.prepare('SELECT value FROM probe').get()).toEqual({ value: 'before' });
    expect(await readFile(credentials, 'utf8')).toBe('original');
    expect(await readFile(join(safetyDir, 'provider-credentials.json'), 'utf8')).toBe('changed');
  });

  it('refuses a damaged backup', async () => {
    const databasePath = join(directory, 'jamrelay.db');
    initializeDatabase({ dbPath: databasePath });
    closeDatabase();
    const backupDir = join(directory, 'backups', 'broken');
    await createApplicationBackup({ databasePath, outputDir: backupDir, credentialFiles: [] });
    await writeFile(join(backupDir, 'jamrelay.db'), 'garbage');
    await expect(
      restoreApplicationBackup({
        backupDir,
        databasePath,
        files: [],
        safetyDir: join(directory, 'backups', 'safety'),
        latestMigration: '9999',
      }),
    ).rejects.toThrow('manifest');
  });
});
