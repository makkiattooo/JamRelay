import { toPlaylistTrack } from '../playlists/normalize.js';
import type { PlaylistTrack } from '../playlists/types.js';
import { requireDatabase } from './history.js';
import type { TasteProfile } from './profile.js';

/** Known tracks of an account: top, saved and own playlists. No request is made. */
export const knownTracks = (connectionId: string): PlaylistTrack[] =>
  (
    requireDatabase()
      .prepare(
        `SELECT item_id id,uri,title,artist,artist_id artistId,album,album_id albumId,release_date releaseDate,
         duration_ms durationMs,explicit,isrc FROM taste_items
         WHERE connection_id=? AND item_type='track' GROUP BY item_id`,
      )
      .all(connectionId) as any[]
  ).map((row) =>
    toPlaylistTrack({
      id: row.id,
      uri: row.uri,
      name: row.title,
      artists: [{ id: row.artistId ?? undefined, name: row.artist }],
      album: { id: row.albumId ?? undefined, name: row.album ?? '', release_date: row.releaseDate },
      explicit: row.explicit === null ? undefined : Boolean(row.explicit),
      metadata: { durationMs: row.durationMs, isrc: row.isrc ?? undefined },
    }),
  );

/** How often artists share a playlist of the listener with the given artist, 0 to 1. */
export function artistNeighbours(connectionId: string, artist: string): Map<string, number> {
  const rows = requireDatabase()
    .prepare(
      `SELECT o.artist artist,COUNT(DISTINCT o.source) n FROM taste_items o
       WHERE o.connection_id=? AND o.source IN (SELECT DISTINCT source FROM taste_items
         WHERE connection_id=? AND source LIKE 'playlist:%' AND artist=?)
       AND o.artist<>? GROUP BY o.artist ORDER BY n DESC LIMIT 300`,
    )
    .all(connectionId, connectionId, artist, artist) as Array<{ artist: string; n: number }>;
  const most = rows[0]?.n ?? 1;
  return new Map(rows.map((row) => [row.artist, row.n / most]));
}

export type NextContext = {
  taste: TasteProfile;
  /** What is playing or was played last. */
  current: PlaylistTrack | null;
  /** Played in this session or already queued: never suggested again. */
  taken: PlaylistTrack[];
  neighbours: Map<string, number>;
  avoidPlayedSince: number;
};

/** Ranks by taste and by how well a track follows the current one. Same input, same answer. */
export function rankNext(pool: PlaylistTrack[], context: NextContext) {
  const { taste, current, neighbours } = context;
  const taken = new Set(context.taken.map((track) => track.recordingKey));
  const lastArtists = new Set(context.taken.slice(0, 3).map((track) => track.artistKey));
  const seen = new Set<string>();
  let recent = 0;
  const ranked = pool
    .filter((track) => {
      if (!track.writable || seen.has(track.recordingKey) || taken.has(track.recordingKey))
        return false;
      seen.add(track.recordingKey);
      if (track.recordingKey === current?.recordingKey || taste.isExcluded(track)) return false;
      if ((taste.lastPlayed(track) ?? 0) >= context.avoidPlayedSince) {
        recent++;
        return false;
      }
      return true;
    })
    .map((track) => {
      const { score, reasons } = taste.explain(track);
      const near = neighbours.get(track.artist) ?? 0;
      const decade = (value: string | null) => value && value.slice(0, 3);
      const era = Boolean(
        current?.releaseDate && decade(track.releaseDate) === decade(current.releaseDate),
      );
      const repeat = track.artistKey === current?.artistKey || lastArtists.has(track.artistKey);
      return {
        track,
        score:
          Math.round(
            Math.max(0, 0.65 * score + 0.25 * near + 0.1 * Number(era) - (repeat ? 0.3 : 0)) * 1000,
          ) / 1000,
        reasons: [
          ...(near >= 0.3 ? [`you often put ${track.artist} next to ${current!.artist}`] : []),
          ...(era ? ['same decade as the current track'] : []),
          ...reasons,
        ].slice(0, 3),
      };
    })
    .sort((a, b) => b.score - a.score || a.track.key.localeCompare(b.track.key));
  return { ranked, skipped_recent: recent };
}
