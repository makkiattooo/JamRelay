import { isIP } from 'node:net';
import { z } from 'zod';
import { withoutDisabledProviders } from './providers/enabled.js';

export const APP_NAME = 'JamRelay';
export const DEFAULT_PORT = 5267;

/** Host-published port for Docker. PORT always remains the container listener port. */
export function hostFacingPort(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.JAMRELAY_HOST_PORT ?? env.JAMRELAY_PORT ?? env.PORT ?? String(DEFAULT_PORT);
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : DEFAULT_PORT;
}

/** Address a host-side browser, MCP client or tunnel uses to reach JamRelay. */
export function localBaseUrl(env: NodeJS.ProcessEnv = process.env) {
  const port = hostFacingPort(env);
  return `http://127.0.0.1:${port}`;
}

/** Preserve an explicit origin, but replace the old generated Docker loopback default. */
export function effectiveBaseUrl(
  settings: Record<string, string | undefined>,
  env: NodeJS.ProcessEnv = process.env,
) {
  const configured = env.PUBLIC_BASE_URL ?? settings.PUBLIC_BASE_URL;
  if (!configured) return localBaseUrl(env);
  if (env.JAMRELAY_INSTALL_MODE === 'docker') {
    try {
      const url = new URL(configured);
      const oldDefault =
        ['localhost', '127.0.0.1'].includes(url.hostname) && (url.port || '80') === '5267';
      if (oldDefault && hostFacingPort(env) !== DEFAULT_PORT) return localBaseUrl(env);
    } catch {
      // Validation reports malformed origins through the existing config path.
    }
  }
  return new URL(configured).origin;
}

const defaultDataPath = (file: string) =>
  process.env.NODE_ENV === 'production' ? `/data/${file}` : `./data/${file}`;

const dataPath = (file: string) =>
  z
    .preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .transform((value) => value ?? defaultDataPath(file));

const optionalNonEmpty = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().url().optional(),
);

/** Express `trust proxy` value, or undefined when the text is not understood. */
export function trustProxySetting(value: string): boolean | number | string[] | undefined {
  const text = value.trim().toLowerCase();
  if (text === 'false' || text === '') return false;
  // "true" used to trust the whole chain, which lets clients spoof their address.
  if (text === 'true') return 1;
  if (/^\d{1,2}$/.test(text)) return Number(text);
  const list = text.split(',').map((entry) => entry.trim());
  return list.every(
    (entry) =>
      ['loopback', 'linklocal', 'uniquelocal'].includes(entry) ||
      isIP(entry.split('/')[0] ?? '') > 0,
  )
    ? list
    : undefined;
}

const schema = z.object({
  SPOTIFY_CLIENT_ID: optionalNonEmpty,
  SPOTIFY_CLIENT_SECRET: optionalNonEmpty,
  SPOTIFY_REDIRECT_URI: optionalUrl,
  SOUNDCLOUD_CLIENT_ID: optionalNonEmpty,
  SOUNDCLOUD_CLIENT_SECRET: optionalNonEmpty,
  SOUNDCLOUD_REDIRECT_URI: optionalUrl,
  APPLE_MUSIC_TEAM_ID: optionalNonEmpty,
  APPLE_MUSIC_KEY_ID: optionalNonEmpty,
  APPLE_MUSIC_PRIVATE_KEY_PATH: optionalNonEmpty,
  APPLE_MUSIC_STOREFRONT: z.string().length(2).default('us'),
  YOUTUBE_CLIENT_ID: optionalNonEmpty,
  YOUTUBE_CLIENT_SECRET: optionalNonEmpty,
  YOUTUBE_REDIRECT_URI: optionalUrl,
  TOKEN_ENCRYPTION_KEY: optionalNonEmpty,
  PROVIDER_CREDENTIAL_STORE_PATH: dataPath('provider-credentials.json'),
  JAMRELAY_DATA_DIR: optionalNonEmpty,
  JAMRELAY_DB_PATH: optionalNonEmpty,
  PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_BASE_URL: z.string().url(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Minutes between background reads of plays and library; 0 turns them off. */
  JAMRELAY_SYNC_MINUTES: z.coerce.number().int().min(0).max(1440).default(20),
  /** Default IANA timezone for local analytics (explicit query values override it). */
  JAMRELAY_ANALYTICS_TIME_ZONE: z
    .string()
    .max(100)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Invalid IANA time zone')
    .default('UTC'),
  /** Deprecated compatibility setting; live monitoring is retired. */
  JAMRELAY_TELEMETRY_SECONDS: z.coerce
    .number()
    .int()
    .min(0)
    .max(60)
    .refine((n) => n === 0 || n >= 5, 'Use 0 or 5–60 seconds')
    .default(0),
  JAMRELAY_TOOLSET: z
    .enum([
      'essential',
      'advanced',
      'core',
      'playback',
      'playlists',
      'playlist_power',
      'discovery',
      'personalization',
      'transfer',
      'diagnostics',
      'dangerous',
      'all',
    ])
    // Releases up to 1.2.0 exposed everything; upgrades must not hide tools.
    // `jamrelay setup` writes "essential" for new installations.
    .default('all'),
  MCP_AUTH_MODE: z.enum(['none', 'bearer']).default('none'),
  MCP_API_KEY: optionalNonEmpty,

  // One owner approval secret protects every OAuth client registration type.
  MCP_OAUTH_OWNER_SECRET: optionalNonEmpty,
  MCP_OWNER_PASSWORD_HASH: optionalNonEmpty,
  MCP_OAUTH_STORE_PATH: dataPath('mcp-oauth.json'),

  // Optional static multi-client registry. A missing file is treated as empty.
  MCP_OAUTH_CLIENTS_PATH: dataPath('mcp-oauth-clients.json'),

  // DCR is enabled by default when MCP OAuth itself is enabled. This lets
  // standards-compliant desktop/CLI clients register their loopback callback
  // automatically. Operators can set this to false and use only pre-registration.
  MCP_OAUTH_DCR_ENABLED: z.enum(['true', 'false']).default('true'),

  // false, true (one proxy hop), a hop count, or a comma separated list of proxy addresses.
  TRUST_PROXY: z
    .string()
    .default('false')
    .refine((value) => trustProxySetting(value) !== undefined, {
      message: 'use false, true, a hop count, or proxy IP addresses / subnets',
    }),
  // Extra browser origins allowed to call /mcp, besides PUBLIC_BASE_URL and loopback.
  MCP_ALLOWED_ORIGINS: optionalNonEmpty,
  // Permissions of the static MCP_API_KEY when it is first used.
  MCP_API_KEY_SCOPE: z.enum(['full', 'read']).default('full'),
  // Every mutation is refused and hidden while enabled.
  JAMRELAY_SAFE_MODE: z.enum(['true', 'false']).default('false'),
  // Enables GET /metrics for callers presenting this bearer token.
  METRICS_TOKEN: optionalNonEmpty,
  // Raise to 50 only for apps with extended quota; see the Spotify February 2026 changes.
  SPOTIFY_SEARCH_PAGE_SIZE: z.coerce.number().int().min(1).max(50).default(10),
  SPOTIFY_MARKET: z.string().length(2).default('PL'),
  SPOTIFY_READ_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(12),
  PLAYLIST_READ_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(8),
  // Optional, disabled-by-default adapter. The endpoint must be an operator-
  // configured API returning { candidates: [{ spotifyId|spotifyUrl }] }.
  ALTERNATE_TRACK_RESOLVER_URL: optionalUrl,
  ALTERNATE_TRACK_RESOLVER_NAME: optionalNonEmpty,
  ALTERNATE_TRACK_RESOLVER_TOKEN: optionalNonEmpty,
  ALTERNATE_TRACK_RESOLVER_TIMEOUT_MS: z.coerce.number().int().min(100).max(10000).default(2500),
  ALTERNATE_TRACK_RESOLVER_MAX_RESULTS: z.coerce.number().int().min(1).max(10).default(5),
});

export type Config = z.infer<typeof schema>;

export function getConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Leftover settings of unreleased providers are ignored rather than failing startup.
  const c = schema.parse(withoutDisabledProviders(env));

  const spotifyKeys = [
    'SPOTIFY_CLIENT_ID',
    'SPOTIFY_CLIENT_SECRET',
    'SPOTIFY_REDIRECT_URI',
  ] as const;
  const configuredSpotifyValues = spotifyKeys.filter((key) => Boolean(c[key]));
  if (configuredSpotifyValues.length > 0 && configuredSpotifyValues.length !== spotifyKeys.length) {
    const missing = spotifyKeys.filter((key) => !c[key]);
    throw new Error(`Incomplete Spotify provider configuration. Missing: ${missing.join(', ')}`);
  }
  const soundCloudKeys = [
    'SOUNDCLOUD_CLIENT_ID',
    'SOUNDCLOUD_CLIENT_SECRET',
    'SOUNDCLOUD_REDIRECT_URI',
  ] as const;
  const configuredSoundCloudValues = soundCloudKeys.filter((key) => Boolean(c[key]));
  if (
    configuredSoundCloudValues.length > 0 &&
    configuredSoundCloudValues.length !== soundCloudKeys.length
  ) {
    const missing = soundCloudKeys.filter((key) => !c[key]);
    throw new Error(`Incomplete SoundCloud provider configuration. Missing: ${missing.join(', ')}`);
  }
  const appleMusicKeys = [
    'APPLE_MUSIC_TEAM_ID',
    'APPLE_MUSIC_KEY_ID',
    'APPLE_MUSIC_PRIVATE_KEY_PATH',
  ] as const;
  const configuredAppleMusicValues = appleMusicKeys.filter((key) => Boolean(c[key]));
  if (
    configuredAppleMusicValues.length > 0 &&
    configuredAppleMusicValues.length !== appleMusicKeys.length
  ) {
    const missing = appleMusicKeys.filter((key) => !c[key]);
    throw new Error(
      `Incomplete Apple Music provider configuration. Missing: ${missing.join(', ')}`,
    );
  }
  const youtubeKeys = [
    'YOUTUBE_CLIENT_ID',
    'YOUTUBE_CLIENT_SECRET',
    'YOUTUBE_REDIRECT_URI',
  ] as const;
  const configuredYoutubeValues = youtubeKeys.filter((key) => Boolean(c[key]));
  if (configuredYoutubeValues.length > 0 && configuredYoutubeValues.length !== youtubeKeys.length) {
    const missing = youtubeKeys.filter((key) => !c[key]);
    throw new Error(`Incomplete YouTube provider configuration. Missing: ${missing.join(', ')}`);
  }
  const encryptedStorageEnabled =
    configuredSpotifyValues.length === spotifyKeys.length ||
    configuredSoundCloudValues.length === soundCloudKeys.length ||
    configuredAppleMusicValues.length === appleMusicKeys.length ||
    configuredYoutubeValues.length === youtubeKeys.length ||
    Boolean(env.PROVIDER_CREDENTIAL_STORE_PATH?.trim());
  if (encryptedStorageEnabled && !c.TOKEN_ENCRYPTION_KEY)
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is required when encrypted credential storage is enabled',
    );

  if (c.MCP_AUTH_MODE === 'bearer' && !c.MCP_API_KEY) {
    throw new Error('MCP_API_KEY is required in bearer mode');
  }

  return c;
}
