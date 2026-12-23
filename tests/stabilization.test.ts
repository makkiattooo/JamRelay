import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatBytes, formatDuration, formatField } from '../src/cli/format.js';
import { knownMessage, languages } from '../src/cli/i18n/index.js';
import { messages } from '../src/cli/i18n/messages.js';
import { describe as render } from '../src/cli/output.js';
import { diagnose } from '../src/runtime/doctor.js';
import { detectState } from '../src/runtime/setup.js';

const original = { ...process.env };
let directory: string;
/** The layout of a Compose deployment: everything in the environment, no settings file. */
const environment = () => ({
  JAMRELAY_INSTALL_MODE: 'docker',
  JAMRELAY_DATA_DIR: directory,
  JAMRELAY_CONFIG_PATH: join(directory, 'jamrelay.env'),
  JAMRELAY_DB_PATH: join(directory, 'jamrelay.db'),
  PROVIDER_CREDENTIAL_STORE_PATH: join(directory, 'provider-credentials.json'),
  MCP_OAUTH_STORE_PATH: join(directory, 'mcp-oauth.json'),
  MCP_OAUTH_CLIENTS_PATH: join(directory, 'mcp-oauth-clients.json'),
  PUBLIC_BASE_URL: 'https://music.example.test',
  TRUST_PROXY: '1',
  HOST: '0.0.0.0',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  MCP_OAUTH_OWNER_SECRET: randomBytes(32).toString('base64url'),
});

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'jamrelay-stab-'));
});
afterEach(() => {
  process.env = { ...original };
  rmSync(directory, { recursive: true, force: true });
});

describe('installation detection', () => {
  it('recognizes environment, file, mixed, partial and fresh installations', () => {
    expect(detectState({}).state).toBe('fresh');
    const settings = environment();
    Object.assign(process.env, settings);
    expect(detectState({}).state).toBe('environment');
    // A file holding only the chosen language does not turn it into an unfinished one.
    expect(detectState({ JAMRELAY_LANGUAGE: 'pl' }).state).toBe('environment');
    expect(detectState(settings).state).toBe('complete');
    delete process.env.MCP_OAUTH_OWNER_SECRET;
    expect(detectState({}).state).toBe('incomplete');
    process.env.MCP_OAUTH_OWNER_SECRET = 'short';
    expect(detectState({}).state).toBe('invalid');
  });
});

describe('diagnostics', () => {
  it('reports a healthy environment-only installation without warnings', async () => {
    // A port nothing listens on and every user may open.
    Object.assign(process.env, environment(), { PORT: '39517' });
    const { closeDatabase, initializeDatabase } = await import('../src/db/database.js');
    initializeDatabase({ dbPath: join(directory, 'jamrelay.db'), dataDir: directory });
    closeDatabase();
    const problems = (await diagnose()).filter((check) =>
      ['warning', 'error'].includes(check.level),
    );
    expect(problems).toEqual([]);
  });
});

describe('localization', () => {
  it('keeps every placeholder in every language', () => {
    const marks = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();
    for (const [english, row] of Object.entries(messages))
      for (const language of languages.filter((item) => item !== 'en'))
        expect(
          [language, english, marks(row[language as 'pl'])],
          `${language}: ${english}`,
        ).toEqual([language, english, marks(english)]);
  });
  it('translates finished sentences and leaves data alone', () => {
    expect(knownMessage('✓ Updated 2.2.0 -> 2.2.1. Verify: jamrelay status', 'pl')).toBe(
      '✓ Zaktualizowano 2.2.0 -> 2.2.1. Sprawdź: jamrelay status',
    );
    expect(knownMessage('GitHub could not be reached. Nothing was changed.', 'de')).toContain(
      'GitHub',
    );
    expect(knownMessage('My Playlist', 'fr')).toBe('My Playlist');
    expect(knownMessage('Cancelled.', 'en')).toBe('Cancelled.');
  });
});

describe('human output', () => {
  it('prints times, sizes and durations for people', () => {
    expect(formatField('updatedAt', 1_798_000_000_000)).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
    expect(formatField('authorized_at', '2026-12-23T10:05:00.000Z')).toBe('2026-12-23 10:05 UTC');
    expect(formatField('tool_count', 43)).toBe(43);
    expect(formatBytes(1_500_000)).toBe('1.5 MB');
    expect(formatDuration(90_061)).toBe('1 d 1 h');
    process.env.JAMRELAY_LANGUAGE = 'en';
    process.env.JAMRELAY_CONFIG_PATH = join(directory, 'none.env');
    writeFileSync(join(directory, 'x'), '');
    expect(render({ verified_at: 1_798_000_000_000, revoked: false })).not.toContain(
      '1798000000000',
    );
  });
});
