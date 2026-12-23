import { getDatabase, isDatabaseInitialized } from '../db/database.js';

const HOUR = 3_600_000;
/** Releases of an artist change; the tracks of a published album practically do not. */
export const CATALOG_TTL = { discography: 3 * 24 * HOUR, latest: 24 * HOUR, album: 30 * 24 * HOUR };
/** Expired entries are kept this long: old data beats none while the provider refuses requests. */
const KEEP_EXPIRED = 90 * 24 * HOUR;

export function readCache<T>(key: string, options: { stale?: boolean } = {}): T | undefined {
  if (!isDatabaseInitialized()) return undefined;
  const row = getDatabase()
    .prepare('SELECT payload FROM catalog_cache WHERE key=? AND expires_at>?')
    .get(key, options.stale ? 0 : Date.now()) as { payload: string } | undefined;
  return row && (JSON.parse(row.payload) as T);
}

export function writeCache(key: string, value: unknown, ttl: number) {
  if (!isDatabaseInitialized()) return;
  const now = Date.now();
  getDatabase()
    .prepare(
      `INSERT INTO catalog_cache (key,payload,fetched_at,expires_at) VALUES (?,?,?,?)
       ON CONFLICT(key) DO UPDATE SET payload=excluded.payload,fetched_at=excluded.fetched_at,expires_at=excluded.expires_at`,
    )
    .run(key, JSON.stringify(value), now, now + ttl);
}

export const pruneCache = () =>
  isDatabaseInitialized()
    ? Number(
        getDatabase()
          .prepare('DELETE FROM catalog_cache WHERE expires_at<=?')
          .run(Date.now() - KEEP_EXPIRED).changes,
      )
    : 0;
