import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Logger } from 'pino';
import type { Config } from '../config.js';
import { pendingMigrations } from '../db/database.js';
import { McpOAuthStore } from '../mcp/oauth.js';
import { EncryptedCredentialStore } from '../providers/credential-store.js';
import { TokenStore, migrateLegacySpotifyTokenStore } from '../spotify/token-store.js';
import { createApplicationBackup } from './backup.js';

export const databasePathFor = (cfg: Config) =>
  cfg.JAMRELAY_DB_PATH ?? path.join(cfg.JAMRELAY_DATA_DIR ?? path.resolve('data'), 'jamrelay.db');

const legacyTokenPath = (cfg: Config) =>
  process.env.SPOTIFY_TOKEN_STORE_PATH?.trim() ||
  path.join(path.dirname(cfg.PROVIDER_CREDENTIAL_STORE_PATH), 'spotify-token.json');

export const stateFiles = (cfg: Config) => [
  { name: 'provider-credentials.json', path: cfg.PROVIDER_CREDENTIAL_STORE_PATH },
  { name: 'mcp-oauth.json', path: cfg.MCP_OAUTH_STORE_PATH },
  { name: 'mcp-oauth-clients.json', path: cfg.MCP_OAUTH_CLIENTS_PATH },
  { name: 'spotify-token.json', path: legacyTokenPath(cfg) },
];

/**
 * Runs before the server opens its state: backs up an older installation and
 * carries its provider account and client authorizations forward. Legacy files
 * are never deleted, so the previous release can still be started again.
 */
export async function prepareUpgrade(cfg: Config, logger: Pick<Logger, 'info' | 'warn'>) {
  const databasePath = databasePathFor(cfg);
  const pending = existsSync(databasePath) ? pendingMigrations(databasePath) : [];
  if (pending.length) {
    const outputDir = path.join(
      path.dirname(databasePath),
      'backups',
      `pre-migration-${new Date().toISOString().replace(/[.:]/g, '-')}`,
    );
    await createApplicationBackup({ databasePath, outputDir, credentialFiles: stateFiles(cfg) });
    logger.info({ event: 'upgrade.backup', output: outputDir, pending }, 'Pre-migration backup');
  }
  const tokenPath = legacyTokenPath(cfg);
  if (existsSync(tokenPath) && cfg.TOKEN_ENCRYPTION_KEY) {
    const result = await migrateLegacySpotifyTokenStore(
      new TokenStore(tokenPath, cfg.TOKEN_ENCRYPTION_KEY),
      new EncryptedCredentialStore(cfg.PROVIDER_CREDENTIAL_STORE_PATH, cfg.TOKEN_ENCRYPTION_KEY),
    );
    if (result === 'imported')
      logger.info({ event: 'upgrade.spotify_token' }, 'Legacy Spotify authorization imported');
  }
  const clients = await new McpOAuthStore(cfg.MCP_OAUTH_STORE_PATH).migrateLegacyGrants([
    'spotify-default',
  ]);
  if (clients)
    logger.warn(
      { event: 'upgrade.client_grants', clients },
      'Existing clients kept full access; review with jamrelay clients permissions',
    );
}

/** Installations created before the 32 character minimum keep starting. */
export function ownerSecretAcceptable(secret: string | undefined, existingState: boolean) {
  return Boolean(secret) && secret!.length >= (existingState ? 16 : 32);
}
