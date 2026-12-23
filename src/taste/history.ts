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
export const creditedArtists = (row: { artist: string; evidence: string | null }): string[] => {
  const { artists } = JSON.parse(row.evidence || '{}') as { artists?: string[] };
  return artists?.length ? artists : row.artist.split(', ');
};

/** Stores observed plays. The same play read twice is stored once. Returns how many were new. */
export function recordPlays(target: Target, plays: Play[], source = 'recently_played'): number {
  const db = requireDatabase();
  const insert = db.prepare(
    `INSERT OR IGNORE INTO listening_events
     (id,spotify_track_id,track_uri,title,artist,album,occurred_at,source,event_type,duration_ms,
      evidence_json,created_at,canonical_track_id,provider_id,connection_id,provider_track_id,
      provider_uri,artist_id,album_id,isrc,context_uri)
     VALUES (?,?,?,?,?,?,?,?,'played',?,?,?,
      (SELECT track_id FROM track_provider_mappings
       WHERE provider_id=? AND connection_id=? AND provider_track_id=? LIMIT 1),
      ?,?,?,?,?,?,?,?)`,
  );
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
        JSON.stringify({ artists: track.artists.map((artist) => artist.name) }),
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
};

const where = (filter: HistoryFilter) => {
  const parts = ['connection_id=?'];
  const values: Array<string | number> = [filter.connectionId];
  const add = (sql: string, ...args: Array<string | number>) => {
    parts.push(sql);
    values.push(...args);
  };
  const like = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;
  if (filter.since !== undefined) add('occurred_at>=?', filter.since);
  if (filter.until !== undefined) add('occurred_at<=?', filter.until);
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
       evidence_json evidence FROM listening_events
       WHERE ${sql} ORDER BY occurred_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...values, filter.limit ?? 20, filter.offset ?? 0) as Array<{
    uri: string;
    title: string;
    artist: string;
    album: string | null;
    playedAt: number;
    evidence: string;
  }>;
  return {
    total: total.n,
    items: items.map(({ evidence, ...play }) => ({
      ...play,
      artists: creditedArtists({ artist: play.artist, evidence }),
    })),
  };
}

/** Most played tracks, artists or albums among the plays JamRelay has recorded. */
export function rankPlays(filter: HistoryFilter, by: 'track' | 'artist' | 'album') {
  const { sql, values } = where(filter);
  const [group, name] = {
    track: ['provider_track_id', 'title'],
    artist: ['COALESCE(artist_id, artist)', 'artist'],
    album: ['COALESCE(album_id, album)', 'album'],
  }[by];
  return requireDatabase()
    .prepare(
      `SELECT ${name} name${by === 'artist' ? '' : ',artist'}${by === 'track' ? ',MAX(provider_uri) uri' : ''},
       COUNT(*) plays,MAX(occurred_at) lastPlayed FROM listening_events
       WHERE ${sql} AND ${name} IS NOT NULL GROUP BY ${group}
       ORDER BY plays DESC,lastPlayed DESC LIMIT ? OFFSET ?`,
    )
    .all(...values, filter.limit ?? 20, filter.offset ?? 0) as Array<Record<string, unknown>>;
}

/** What the recorded history covers, so nobody mistakes "not recorded" for "never played". */
export function historyCoverage(connectionId: string) {
  const row = requireDatabase()
    .prepare(
      'SELECT COUNT(*) plays,MIN(occurred_at) since,MAX(occurred_at) latest FROM listening_events WHERE connection_id=?',
    )
    .get(connectionId) as { plays: number; since: number | null; latest: number | null };
  const sync = requireDatabase()
    .prepare("SELECT gaps FROM sync_state WHERE connection_id=? AND source='history'")
    .get(connectionId) as { gaps: number } | undefined;
  return {
    plays: row.plays,
    since: row.since === null ? null : new Date(row.since).toISOString(),
    latest: row.latest === null ? null : new Date(row.latest).toISOString(),
    possible_gaps: sync?.gaps ?? 0,
  };
}
