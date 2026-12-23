import { afterEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { getConfig } from '../src/config.js';
import { effectiveBaseUrl, hostFacingPort, localBaseUrl } from '../src/config.js';

const original = { ...process.env };

const baseEnv = () => ({
  SPOTIFY_CLIENT_ID: 'spotify-client',
  SPOTIFY_CLIENT_SECRET: 'spotify-secret',
  SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:5267/auth/providers/spotify/callback',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  PUBLIC_BASE_URL: 'http://127.0.0.1:5267',
  MCP_AUTH_MODE: 'none',
});

const useEnv = (values: Record<string, string>) => {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, original, values);
  for (const key of [
    'MCP_OAUTH_OWNER_SECRET',
    'MCP_API_KEY',
    'MCP_OAUTH_CLIENTS_PATH',
    'MCP_OAUTH_DCR_ENABLED',
    'JAMRELAY_DATA_DIR',
    'JAMRELAY_DB_PATH',
    'SOUNDCLOUD_CLIENT_ID',
    'SOUNDCLOUD_CLIENT_SECRET',
    'SOUNDCLOUD_REDIRECT_URI',
  ])
    if (!(key in values)) delete process.env[key];
};

afterEach(() => {
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, original);
});

describe('configuration', () => {
  it('keeps the Docker listener separate from the host-published address', () => {
    const env = {
      JAMRELAY_INSTALL_MODE: 'docker',
      JAMRELAY_HOST_PORT: '15267',
      PORT: '5267',
    } as NodeJS.ProcessEnv;
    expect(hostFacingPort(env)).toBe(15267);
    expect(localBaseUrl(env)).toBe('http://127.0.0.1:15267');
    expect(effectiveBaseUrl({ PUBLIC_BASE_URL: 'http://localhost:5267' }, env)).toBe(
      'http://127.0.0.1:15267',
    );
    expect(effectiveBaseUrl({ PUBLIC_BASE_URL: 'https://music.example.org' }, env)).toBe(
      'https://music.example.org',
    );
  });
  it('allows MCP OAuth to be completely disabled', () => {
    useEnv(baseEnv());
    const cfg = getConfig();
    expect(cfg.MCP_OAUTH_OWNER_SECRET).toBeUndefined();
    expect(cfg.MCP_OAUTH_STORE_PATH).toContain('mcp-oauth.json');
    expect(cfg.MCP_OAUTH_CLIENTS_PATH).toContain('mcp-oauth-clients.json');
    expect(cfg.MCP_OAUTH_DCR_ENABLED).toBe('true');
  });

  it('allows owner-only OAuth configuration for DCR clients', () => {
    useEnv({ ...baseEnv(), MCP_OAUTH_OWNER_SECRET: 'owner-secret' });
    const cfg = getConfig();
    expect(cfg.MCP_OAUTH_OWNER_SECRET).toBe('owner-secret');
    expect(cfg.MCP_OAUTH_DCR_ENABLED).toBe('true');
  });

  it('requires MCP_API_KEY when static bearer mode is enabled', () => {
    useEnv({ ...baseEnv(), MCP_AUTH_MODE: 'bearer' });
    expect(() => getConfig()).toThrow(/MCP_API_KEY is required/);
  });

  it('defaults the application port to 5267', () => {
    useEnv(baseEnv());
    expect(getConfig().PORT).toBe(5267);
  });

  it('accepts canonical JAMRELAY storage variables', () => {
    useEnv({
      ...baseEnv(),
      JAMRELAY_DATA_DIR: '/canonical/data',
      JAMRELAY_DB_PATH: '/canonical/db.sqlite',
    });
    expect(getConfig().JAMRELAY_DATA_DIR).toBe('/canonical/data');
    expect(getConfig().JAMRELAY_DB_PATH).toBe('/canonical/db.sqlite');
  });

  it('allows a zero-provider configuration without Spotify credentials or encryption key', () => {
    useEnv({ PUBLIC_BASE_URL: 'http://127.0.0.1:5267', MCP_AUTH_MODE: 'none' });
    const cfg = getConfig();
    expect(cfg.SPOTIFY_CLIENT_ID).toBeUndefined();
    expect(cfg.TOKEN_ENCRYPTION_KEY).toBeUndefined();
  });

  it('rejects a partial Spotify provider configuration clearly', () => {
    useEnv({
      PUBLIC_BASE_URL: 'http://127.0.0.1:5267',
      MCP_AUTH_MODE: 'none',
      SPOTIFY_CLIENT_ID: 'only-id',
    });
    expect(() => getConfig()).toThrow(/Incomplete Spotify provider configuration/);
  });

  it('ignores settings of providers that are not released', () => {
    useEnv({
      ...baseEnv(),
      SOUNDCLOUD_CLIENT_ID: 'only-id',
      YOUTUBE_CLIENT_ID: 'x',
      APPLE_MUSIC_TEAM_ID: 'y',
    });
    const config = getConfig();
    expect(config.SOUNDCLOUD_CLIENT_ID).toBeUndefined();
    expect(config.YOUTUBE_CLIENT_ID).toBeUndefined();
    expect(config.APPLE_MUSIC_TEAM_ID).toBeUndefined();
  });

  it('requires encryption when Spotify credentials enable encrypted storage', () => {
    useEnv({
      SPOTIFY_CLIENT_ID: 'id',
      SPOTIFY_CLIENT_SECRET: 'secret',
      SPOTIFY_REDIRECT_URI: 'https://example.com/cb',
      PUBLIC_BASE_URL: 'http://127.0.0.1:5267',
      MCP_AUTH_MODE: 'none',
    });
    expect(() => getConfig()).toThrow(/TOKEN_ENCRYPTION_KEY is required/);
  });
});
