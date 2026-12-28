import { createHash } from 'node:crypto';
import { getDatabase, isDatabaseInitialized } from '../db/database.js';
import type { MusicCandidate } from '../music/normalize.js';

export type Target = { provider: string; connectionId: string };
export type Play = { playedAt: string | number; contextUri?: string; track: MusicCandidate | null };

export const requireDatabase = () => {
  if (!isDatabaseInitialized()) throw new Error('state_database_required');
  return getDatabase();
};

/**
 * Names can contain the separator ("Tyler, The Creator"), so the credits are stored as a list.
 * Plays recorded before 2.1 only have the joined text.
 */
type ArtistCredit = { id?: string; name: string };
type CreditRow = { artist: string; evidence: string | null; artistId?: string | null };
/** Old observations have names but may not have IDs for featured artists. */
export function artistCredits(row: CreditRow): ArtistCredit[] {
  try {
    const data = JSON.parse(row.evidence || '{}') as {
      artistCredits?: ArtistCredit[];
      artists?: string[];
    };
    if (
      Array.isArray(data.artistCredits) &&
      data.artistCredits.length &&
      data.artistCredits.every((credit) => credit && typeof credit.name === 'string')
    )
      return data.artistCredits;
    if (
      Array.isArray(data.artists) &&
      data.artists.length &&
      data.artists.every((name) => typeof name === 'string')
    )
      return data.artists.map((name, i) => ({
        name,
        ...(i === 0 && row.artistId ? { id: row.artistId } : {}),
      }));
  } catch {
    // Invalid legacy evidence must not break the entire history.
  }
  // With no structured evidence, commas are ambiguous; never invent separate credits.
  return [{ name: row.artist, ...(row.artistId ? { id: row.artistId } : {}) }];
}
export const creditedArtists = (row: CreditRow) => artistCredits(row).map((credit) => credit.name);

/** Stores observed plays. The same play read twice is stored once. Returns how many were new. */
export function recordPlays(target: Target, plays: Play[], source = 'recently_played'): number {
  const db = requireDatabase();
  const insert = db.prepare(
    `INSERT INTO listening_events
     (id,spotify_track_id,track_uri,title,artist,album,occurred_at,source,event_type,duration_ms,
      evidence_json,created_at,canonical_track_id,provider_id,connection_id,provider_track_id,
      provider_uri,artist_id,album_id,isrc,context_uri)
     VALUES (?,?,?,?,?,?,?,?,'played',?,?,?,
      (SELECT track_id FROM track_provider_mappings
       WHERE provider_id=? AND connection_id=? AND provider_track_id=? LIMIT 1),
      ?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
  );
  const enrich = db.prepare(`UPDATE listening_events SET
    evidence_json=?, artist_id=COALESCE(?, artist_id), album_id=COALESCE(?, album_id),
    isrc=COALESCE(?, isrc)
    WHERE provider_id=? AND connection_id=? AND provider_track_id=? AND occurred_at=? AND source=? AND event_type='played'`);
  let added = 0;
  db.exec('BEGIN');
  try {
    for (const { playedAt, contextUri, track } of plays) {
      const at = typeof playedAt === 'number' ? playedAt : Date.parse(playedAt);
      if (!track?.id || !Number.isFinite(at)) continue;
      const { provider, connectionId } = target;
      const id = createHash('sha256')
        .update([provider, connectionId, track.id, at, source, 'played'].join('\0'))
        .digest('hex');
      const uri = String(track.metadata?.providerUri ?? track.id);
      const evidence = JSON.stringify({
        artists: track.artists.map((artist) => artist.name),
        artistCredits: track.artists.map(({ id, name }) => ({ id, name })),
        releaseDate: track.album?.release_date,
      });
      const result = insert.run(
        id,
        track.id,
        uri,
        track.name,
        track.artists.map((artist) => artist.name).join(', '),
        track.album?.name ?? null,
        at,
        source,
        (track.metadata?.durationMs as number) ?? null,
        evidence,
        Date.now(),
        provider,
        connectionId,
        track.id,
        provider,
        connectionId,
        track.id,
        uri,
        track.artists[0]?.id ?? null,
        track.album?.id ?? null,
        (track.metadata?.isrc as string) ?? null,
        contextUri ?? null,
      );
      added += Number(result.changes);
      if (!result.changes)
        enrich.run(
          evidence,
          track.artists[0]?.id ?? null,
          track.album?.id ?? null,
          (track.metadata?.isrc as string) ?? null,
          provider,
          connectionId,
          track.id,
          at,
          source,
        );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return added;
}

export type HistoryFilter = {
  connectionId: string;
  since?: number;
  until?: number;
  artist?: string;
  track?: string;
  limit?: number;
  offset?: number;
  artistCredit?: 'all' | 'primary';
  trackGrouping?: 'recording' | 'release';
  timeZone?: string;
};

const where = (filter: HistoryFilter) => {
  const parts = ['connection_id=?', "event_type='played'"];
  const values: Array<string | number> = [filter.connectionId];
  const add = (sql: string, ...args: Array<string | number>) => {
    parts.push(sql);
    values.push(...args);
  };
  const like = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
  if (filter.since !== undefined) add('occurred_at>=?', filter.since);
  if (filter.until !== undefined) add('occurred_at<?', filter.until);
  if (filter.artist) add("artist LIKE ? ESCAPE '\\'", like(filter.artist));
  if (filter.track) {
    const id = filter.track.match(/track[:/]([A-Za-z0-9]+)/)?.[1] ?? filter.track;
    add("(provider_track_id=? OR title LIKE ? ESCAPE '\\')", id, like(filter.track));
  }
  return { sql: parts.join(' AND '), values };
};

export function listPlays(filter: HistoryFilter) {
  const { sql, values } = where(filter);
  const db = requireDatabase();
  const total = db
    .prepare(`SELECT COUNT(*) n FROM listening_events WHERE ${sql}`)
    .get(...values) as {
    n: number;
  };
  const items = db
    .prepare(
      `SELECT provider_uri uri,title,artist,album,occurred_at playedAt,
       evidence_json evidence,artist_id artistId FROM listening_events
       WHERE ${sql} ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?`,
    )
    .all(...values, filter.limit ?? 20, filter.offset ?? 0) as Array<{
    uri: string;
    title: string;
    artist: string;
    album: string | null;
    playedAt: number;
    evidence: string;
    artistId: string | null;
  }>;
  return {
    total: total.n,
    items: items.map(({ evidence, artistId, ...play }) => ({
      ...play,
      artists: creditedArtists({ artist: play.artist, evidence, artistId }),
    })),
  };
}

/** Only unambiguous provider IDs or ISRCs are used to consolidate recordings. */
const recordingGroup = `CASE WHEN NULLIF(TRIM(isrc),'') IS NOT NULL THEN 'isrc:' || UPPER(TRIM(isrc))
  WHEN canonical_track_id IS NOT NULL THEN 'canonical:' || canonical_track_id
  ELSE 'release:' || provider_track_id END`;

type Rank = { name: string; plays: number; lastPlayed: number; id?: string };
const rankOrder = (a: Rank, b: Rank) =>
  b.plays - a.plays ||
  b.lastPlayed - a.lastPlayed ||
  a.name.localeCompare(b.name) ||
  (a.id ?? '').localeCompare(b.id ?? '');

function rankArtists(filter: HistoryFilter): Rank[] {
  const { sql, values } = where(filter);
  const statement = requireDatabase().prepare(
    `SELECT artist,artist_id artistId,evidence_json evidence,MAX(occurred_at) at,COUNT(*) plays
     FROM listening_events WHERE ${sql}
     GROUP BY artist,artist_id,evidence_json ORDER BY at DESC,artist,artistId,evidence`,
  );
  type Row = CreditRow & { at: number; plays: number };
  const names = new Map<string, Set<string>>();
  const nameKey = (name: string) => name.normalize('NFKC').trim().toLowerCase();
  // Resolve legacy name-only credits only when exactly one observed ID has that name.
  for (const row of statement.iterate(...values) as Iterable<Row>) {
    for (const credit of artistCredits(row)) {
      if (!credit.id || !credit.name) continue;
      const key = nameKey(credit.name);
      const ids = names.get(key) ?? new Set<string>();
      ids.add(credit.id);
      names.set(key, ids);
    }
  }
  const ranks = new Map<string, Rank>();
  for (const row of statement.iterate(...values) as Iterable<Row>) {
    const seen = new Set<string>();
    const credits = artistCredits(row);
    for (const credit of filter.artistCredit === 'primary' ? credits.slice(0, 1) : credits) {
      if (!credit.name.trim()) continue;
      const key = nameKey(credit.name);
      const ids = names.get(key);
      const id = credit.id ?? (ids?.size === 1 ? [...ids][0] : undefined);
      const identity = id ? 'id:' + id : 'name:' + key;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const rank = ranks.get(identity);
      if (rank) rank.plays += row.plays;
      else
        ranks.set(identity, {
          name: credit.name,
          ...(id ? { id } : {}),
          plays: row.plays,
          lastPlayed: row.at,
        });
    }
  }
  return [...ranks.values()]
    .sort(rankOrder)
    .slice(filter.offset ?? 0, (filter.offset ?? 0) + (filter.limit ?? 20));
}

/** Explicit local-day/month/hour buckets: no assumptions about a user's timezone. */
function rankTime(filter: HistoryFilter, by: 'day' | 'month' | 'hour'): Rank[] {
  const { sql, values } = where(filter);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: filter.timeZone ?? 'UTC',
    year: 'numeric',
    month: '2-digit',
    ...(by !== 'month' ? { day: '2-digit' } : {}),
    ...(by === 'hour' ? { hour: '2-digit', hourCycle: 'h23' } : {}),
  });
  const result = new Map<string, Rank>();
  for (const row of requireDatabase()
    .prepare(`SELECT occurred_at at FROM listening_events WHERE ${sql}`)
    .iterate(...values) as Iterable<{ at: number }>) {
    const parts = Object.fromEntries(
      formatter.formatToParts(row.at).map(({ type, value }) => [type, value]),
    );
    const name =
      by === 'hour'
        ? parts.hour!
        : by === 'month'
          ? `${parts.year}-${parts.month}`
          : `${parts.year}-${parts.month}-${parts.day}`;
    const item = result.get(name);
    if (item) {
      item.plays++;
      item.lastPlayed = Math.max(item.lastPlayed, row.at);
    } else result.set(name, { name, plays: 1, lastPlayed: row.at });
  }
  return [...result.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(filter.offset ?? 0, (filter.offset ?? 0) + (filter.limit ?? 20));
}

/** Rankings choose one deterministic representative from the latest matching play. */
export function rankPlays(
  filter: HistoryFilter,
  by: 'track' | 'artist' | 'album' | 'day' | 'month' | 'hour',
) {
  if (by === 'artist') return rankArtists(filter);
  if (by === 'day' || by === 'month' || by === 'hour') return rankTime(filter, by);
  const { sql, values } = where(filter);
  const group =
    by === 'track'
      ? filter.trackGrouping === 'release'
        ? 'provider_track_id'
        : recordingGroup
      : 'COALESCE(album_id, album)';
  const name = by === 'track' ? 'title' : 'album';
  return requireDatabase()
    .prepare(
      `WITH ranked AS (
      SELECT ${name} name,artist,provider_uri uri,occurred_at lastPlayed,
        COUNT(*) OVER (PARTITION BY ${group}) plays,
        ROW_NUMBER() OVER (PARTITION BY ${group} ORDER BY occurred_at DESC,id DESC) position
      FROM listening_events WHERE ${sql} AND ${name} IS NOT NULL
    )
    SELECT name,artist${by === 'track' ? ',uri' : ''},plays,lastPlayed FROM ranked
    WHERE position=1 ORDER BY plays DESC,lastPlayed DESC,name,ranked.uri LIMIT ? OFFSET ?`,
    )
    .all(...values, filter.limit ?? 20, filter.offset ?? 0) as Array<Record<string, unknown>>;
}

export function historyWindow(filter: HistoryFilter) {
  const { sql, values } = where(filter);
  const row = requireDatabase()
    .prepare(
      `SELECT COUNT(*) plays,MIN(occurred_at) since,MAX(occurred_at) latest,
     COUNT(DISTINCT provider_track_id) unique_releases,COUNT(DISTINCT ${recordingGroup}) unique_recordings
     FROM listening_events WHERE ${sql}`,
    )
    .get(...values) as {
    plays: number;
    since: number | null;
    latest: number | null;
    unique_releases: number;
    unique_recordings: number;
  };
  return {
    ...row,
    since: row.since === null ? null : new Date(row.since).toISOString(),
    latest: row.latest === null ? null : new Date(row.latest).toISOString(),
    requested_since: filter.since === undefined ? null : new Date(filter.since).toISOString(),
    requested_until_exclusive:
      filter.until === undefined ? null : new Date(filter.until).toISOString(),
  };
}

/** Coverage is observed history, never a claim of completeness or actual listen time. */
export function historyCoverage(connectionId: string) {
  const row = requireDatabase()
    .prepare(
      "SELECT COUNT(*) plays,MIN(occurred_at) since,MAX(occurred_at) latest FROM listening_events WHERE connection_id=? AND event_type='played'",
    )
    .get(connectionId) as { plays: number; since: number | null; latest: number | null };
  const { plays } = row;
  const since = row.since === null ? null : new Date(row.since).toISOString();
  const latest = row.latest === null ? null : new Date(row.latest).toISOString();
  const sync = requireDatabase()
    .prepare(
      "SELECT gaps,last_success_at lastSuccess,last_error lastError,history_pages pages,history_received received,history_rejected rejected,history_stop_reason stopReason,history_bootstrap_limited bootstrapLimited FROM sync_state WHERE connection_id=? AND source='history'",
    )
    .get(connectionId) as
    | {
        gaps: number;
        lastSuccess: number | null;
        lastError: string | null;
        pages: number;
        received: number;
        rejected: number;
        stopReason: string | null;
        bootstrapLimited: number;
      }
    | undefined;
  return {
    plays,
    since,
    latest,
    possible_gaps: sync?.gaps ?? 0,
    completeness: 'observed_only',
    last_sync: sync?.lastSuccess ? new Date(sync.lastSuccess).toISOString() : null,
    ...(sync?.lastError ? { sync_error: sync.lastError } : {}),
    ...(sync?.stopReason
      ? {
          last_scan: {
            pages: sync.pages,
            received: sync.received,
            rejected: sync.rejected,
            stop_reason: sync.stopReason,
          },
        }
      : {}),
    initial_history_limited: Boolean(sync?.bootstrapLimited),
  };
}
