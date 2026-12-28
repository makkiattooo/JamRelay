import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { getDatabase } from '../db/database.js';

const MAX_FILE = 128 * 1024 * 1024;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const validText = (value: unknown, max = 1024): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

// Store broad platform categories only, not client fingerprints or arbitrary export text.
function platformCategory(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.toLowerCase();
  if (/web|browser|chrome|firefox|safari|edge/.test(text)) return 'web';
  if (/android/.test(text)) return 'android';
  if (/iphone|ipad|ios/.test(text)) return 'ios';
  if (/windows/.test(text)) return 'windows';
  if (/mac|osx/.test(text)) return 'macos';
  if (/linux/.test(text)) return 'linux';
  if (/chromecast|cast/.test(text)) return 'cast';
  if (/tv|television/.test(text)) return 'tv';
  if (/speaker|sonos|alexa/.test(text)) return 'speaker';
  if (/playstation|xbox/.test(text)) return 'console';
  return 'other';
}

export function importSpotifyHistory(
  connectionId: string,
  input: unknown,
  dryRun = false,
  authoritative = false,
) {
  if (!connectionId || connectionId.length > 200 || !Array.isArray(input))
    throw new Error('INVALID_IMPORT');
  const db = getDatabase();
  if (
    !db
      .prepare("SELECT 1 FROM provider_connections WHERE connection_id=? AND provider_id='spotify'")
      .get(connectionId) &&
    connectionId !== 'spotify-default'
  )
    throw new Error('INVALID_IMPORT_ACCOUNT');
  let rejected = 0,
    nonMusic = 0,
    duplicates = 0,
    added = 0,
    first = Infinity,
    last = -Infinity;
  const seen = new Set<string>();
  const exists = db.prepare('SELECT 1 FROM imported_playback WHERE id=?');
  const insert = db.prepare('INSERT OR IGNORE INTO imported_playback VALUES(?,?,?,?,?,?,?,?,?,?)');
  const now = Date.now();
  db.exec(dryRun ? 'BEGIN' : 'BEGIN IMMEDIATE');
  try {
    for (const raw of input) {
      if (!raw || typeof raw !== 'object') {
        rejected++;
        continue;
      }
      const r = raw as Record<string, unknown>;
      if (
        r.spotify_track_uri == null &&
        (r.spotify_episode_uri || r.episode_name || r.audiobook_uri)
      ) {
        nonMusic++;
        continue;
      }
      const track =
        typeof r.spotify_track_uri === 'string' &&
        /^spotify:track:([A-Za-z0-9]{1,64})$/.exec(r.spotify_track_uri);
      const at =
        typeof r.ts === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(r.ts) ? Date.parse(r.ts) : NaN;
      const ms = r.ms_played;
      if (
        !track ||
        !Number.isSafeInteger(at) ||
        at < 0 ||
        at > now + 86400000 ||
        typeof ms !== 'number' ||
        !Number.isSafeInteger(ms) ||
        ms < 0 ||
        ms > 86400000 ||
        !validText(r.master_metadata_track_name) ||
        !validText(r.master_metadata_album_artist_name)
      ) {
        rejected++;
        continue;
      }
      const platform = platformCategory(r.platform);
      const album = validText(r.master_metadata_album_album_name)
        ? r.master_metadata_album_album_name.trim()
        : null;
      const id = hash(JSON.stringify([connectionId, track[1], at, ms, platform]));
      first = Math.min(first, at);
      last = Math.max(last, at);
      if (seen.has(id)) {
        duplicates++;
        continue;
      }
      seen.add(id);
      if (exists.get(id)) {
        duplicates++;
        continue;
      }
      if (!dryRun)
        insert.run(
          id,
          connectionId,
          track[1]!,
          r.master_metadata_track_name.trim(),
          r.master_metadata_album_artist_name.trim(),
          album,
          at,
          ms,
          platform,
          now,
        );
      added++;
    }
    // Only fully parsed batches can define a coverage interval. Rejected music rows
    // must not silently suppress API observations.
    if (seen.size && rejected === 0 && authoritative && !dryRun) {
      const digest = hash([...seen].sort().join('\n'));
      db.prepare('INSERT OR IGNORE INTO listening_imports VALUES(?,?,?,?,?,?)').run(
        connectionId,
        digest,
        first,
        last,
        now,
        seen.size,
      );
    }
    db.exec(dryRun ? 'ROLLBACK' : 'COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return {
    dry_run: dryRun,
    received: input.length,
    added,
    duplicates,
    rejected,
    non_music: nonMusic,
    first_at: Number.isFinite(first) ? new Date(first).toISOString() : null,
    last_at: Number.isFinite(last) ? new Date(last).toISOString() : null,
    coverage_registered: !dryRun && authoritative && seen.size > 0 && rejected === 0,
  };
}

export function importSpotifyFile(
  connectionId: string,
  path: string,
  dryRun = false,
  authoritative = false,
) {
  let input: unknown;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > MAX_FILE) throw new Error('INVALID_IMPORT_FILE');
    const data = readFileSync(path, 'utf8');
    if (Buffer.byteLength(data) > MAX_FILE) throw new Error('INVALID_IMPORT_FILE');
    input = JSON.parse(data.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('INVALID_IMPORT_FILE');
  }
  return importSpotifyHistory(connectionId, input, dryRun, authoritative);
}

export function importCoverage(connectionId: string) {
  const db = getDatabase();
  const row = db
    .prepare(
      'SELECT COUNT(*) records,MIN(ended_at) first,MAX(ended_at) last,COALESCE(SUM(listened_ms),0) listened_ms FROM imported_playback WHERE connection_id=?',
    )
    .get(connectionId) as {
    records: number;
    first: number | null;
    last: number | null;
    listened_ms: number;
  };
  const ranges = (
    db
      .prepare('SELECT COUNT(*) n FROM listening_imports WHERE connection_id=?')
      .get(connectionId) as { n: number }
  ).n;
  return {
    records: row.records,
    first_at: row.first === null ? null : new Date(row.first).toISOString(),
    last_at: row.last === null ? null : new Date(row.last).toISOString(),
    listened_ms: row.listened_ms,
    authoritative_batches: ranges,
  };
}
