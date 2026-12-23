import * as z from 'zod/v4';
import {
  getAlbumsWithTracks,
  getDiscography,
  getSomeReleases,
  isLimited,
  primaryEditions,
  type Release,
} from '../catalog/discography.js';
import { requireDatabase } from '../taste/history.js';
import { isDatabaseInitialized } from '../db/database.js';
import { parseProviderIdentifier } from '../providers/identifiers.js';
import { CapabilityUnavailableError } from '../providers/errors.js';
import type { ProviderConnection } from '../providers/types.js';
import { knownTracks } from '../taste/next.js';
import type { TasteProfile } from '../taste/profile.js';
import { mapLimit } from '../utils/concurrency.js';
import { shuffled } from './arrange.js';
import { toPlaylistTrack } from './normalize.js';
import type { PlaylistTrack } from './types.js';

export const SOURCE_TYPES = [
  'tracks',
  'playlist',
  'album',
  'artist',
  'saved_tracks',
  'saved_albums',
  'top_tracks',
  'history',
  'favorite_artists',
  'new_releases',
] as const;

/** Where tracks come from. ids belongs to tracks, playlist, album and artist only. */
export const SOURCE_SCHEMA = z
  .strictObject({
    type: z.enum(SOURCE_TYPES),
    ids: z.array(z.string().min(1)).min(1).max(500).optional().describe('IDs or URIs'),
    range: z.enum(['short', 'medium', 'long']).optional().describe('top_tracks only'),
    artists: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe('favorite_artists, new_releases: how many artists (default 12)'),
    days: z.number().int().min(1).max(3650).optional().describe('history, new_releases'),
  })
  .meta({ id: 'Source', description: 'Track source' });
export type Source = z.infer<typeof SOURCE_SCHEMA>;

export class SourceError extends Error {
  readonly code = 'SOURCE_INVALID';
}

/** Nothing was observed about the listener yet. Other sources can still fill the playlist. */
export class NoFavouritesError extends SourceError {
  constructor() {
    super('No favourite artists are known yet. Read the taste profile with refresh first.');
  }
}

export type SourceContext = {
  connection: ProviderConnection;
  taste: TasteProfile;
  readPlaylist: (id: string) => Promise<PlaylistTrack[]>;
  seed: number;
  now?: number;
  /** Filled when a source could only be read in part. */
  warnings?: string[];
};

const ALLOWED: Record<Source['type'], Array<keyof Source>> = {
  tracks: ['ids'],
  playlist: ['ids'],
  album: ['ids'],
  artist: ['ids'],
  saved_tracks: [],
  saved_albums: [],
  top_tracks: ['range'],
  history: ['days'],
  favorite_artists: ['artists'],
  new_releases: ['artists', 'days'],
};

/** A parameter that would do nothing is refused instead of being ignored. */
export function assertSource(source: Source) {
  const { type, ...rest } = source;
  for (const [key, value] of Object.entries(rest))
    if (value !== undefined && !ALLOWED[type].includes(key as keyof Source))
      throw new SourceError(`Source ${type} does not take ${key}.`);
  if (ALLOWED[type].includes('ids') && !source.ids)
    throw new SourceError(`Source ${type} needs ids.`);
}

const MAX_SAVED = 5000;
const DAY = 86_400_000;

async function pages<T>(read: (offset: number) => Promise<any>, max: number): Promise<T[]> {
  const first = await read(0);
  const items: T[] = [...(first?.items ?? [])];
  const offsets: number[] = [];
  for (let offset = 50; offset < Math.min(first?.total ?? 0, max); offset += 50)
    offsets.push(offset);
  const rest = await mapLimit(offsets, { concurrency: 4 }, read);
  return [...items, ...rest.flatMap((page) => page?.items ?? [])];
}

/** Tracks of an artist's own albums, EPs and singles, one edition per release. */
async function artistTracks(context: SourceContext, artistId: string) {
  const releases = primaryEditions(await getDiscography(context.connection, artistId)).filter(
    (release) => ['album', 'ep', 'single'].includes(release.type),
  );
  const albums = await getAlbumsWithTracks(
    context.connection,
    releases.map((release) => release.id),
  );
  return albums.flatMap((album) => album.tracks);
}

const LIMITED =
  'Spotify currently refuses catalogue requests, so only tracks already known to JamRelay were used for some artists.';

/** Reads a few releases of each artist, then goes on with what it has when requests are refused. */
async function sampleReleases(context: SourceContext, artists: Array<{ id?: string }>) {
  let refused = false;
  const lists = await mapLimit(artists, { concurrency: 2 }, async (artist) => {
    try {
      return await getSomeReleases(context.connection, artist.id!);
    } catch (error) {
      if (!isLimited(error)) throw error;
      refused = true;
      return [];
    }
  });
  if (refused) context.warnings?.push(LIMITED);
  return lists.map((list) =>
    primaryEditions(list).filter((release) => ['album', 'ep', 'single'].includes(release.type)),
  );
}

async function tracksOf(context: SourceContext, releases: Release[]) {
  try {
    return await getAlbumsWithTracks(
      context.connection,
      releases.map((release) => release.id),
    );
  } catch (error) {
    if (!isLimited(error)) throw error;
    if (!context.warnings?.includes(LIMITED)) context.warnings?.push(LIMITED);
    return [];
  }
}

const interleave = <T>(lists: T[][]) => {
  const out: T[] = [];
  for (let i = 0; lists.some((list) => i < list.length); i++)
    for (const list of lists) if (i < list.length) out.push(list[i]!);
  return out;
};

export async function loadSource(source: Source, context: SourceContext): Promise<PlaylistTrack[]> {
  assertSource(source);
  const { connection } = context;
  const provider = connection.summary.provider;
  const missing = (capability: 'catalog' | 'library') =>
    new CapabilityUnavailableError(capability, provider, connection.summary.connectionId);
  const ids = (type: 'track' | 'album' | 'artist' | 'playlist') =>
    source.ids!.map((value) =>
      provider === 'spotify' ? parseProviderIdentifier(value, provider, type).id : value,
    );
  switch (source.type) {
    case 'tracks': {
      if (!connection.catalog) throw missing('catalog');
      const wanted = ids('track');
      const catalog = connection.catalog;
      const found = catalog.getTracks
        ? await catalog.getTracks(wanted)
        : await mapLimit(wanted, { concurrency: 4 }, (id) => catalog.getTrack(id));
      const unknown = wanted.filter((_, index) => !found[index]);
      if (unknown.length)
        throw new SourceError(`Unknown track IDs: ${unknown.slice(0, 5).join(', ')}.`);
      return found.map((track) => toPlaylistTrack(track));
    }
    case 'playlist': {
      const lists = await mapLimit(ids('playlist'), { concurrency: 2 }, context.readPlaylist);
      return lists.flat();
    }
    case 'album': {
      const albums = await getAlbumsWithTracks(connection, ids('album'));
      if (!albums.length) throw new SourceError('None of the albums was found.');
      return albums.flatMap((album) => album.tracks);
    }
    case 'artist':
      return (
        await mapLimit(ids('artist'), { concurrency: 2 }, (id) => artistTracks(context, id))
      ).flat();
    case 'saved_tracks': {
      const library = connection.library;
      if (!library) throw missing('library');
      const items = await pages<unknown>(
        (offset) => library.listSavedTracks({ limit: 50, offset }) as Promise<any>,
        MAX_SAVED,
      );
      return items.map((item) => toPlaylistTrack(item));
    }
    case 'saved_albums': {
      const library = connection.library;
      if (!library?.listSavedAlbums) throw missing('library');
      const items = await pages<any>(
        (offset) => library.listSavedAlbums!({ limit: 50, offset }),
        1000,
      );
      const albums = await getAlbumsWithTracks(
        connection,
        items.flatMap((item) => (item.album?.id ? [item.album.id] : [])),
      );
      return albums.flatMap((album) => album.tracks);
    }
    case 'top_tracks': {
      if (!connection.catalog?.getTopTracks) throw missing('catalog');
      const page: any = await connection.catalog.getTopTracks({
        time_range: `${source.range ?? 'medium'}_term`,
        limit: 50,
      });
      return (page?.items ?? []).map((track: unknown) => toPlaylistTrack(track));
    }
    case 'history': {
      if (!isDatabaseInitialized()) throw new Error('state_database_required');
      const since = (context.now ?? Date.now()) - (source.days ?? 90) * DAY;
      return (
        requireDatabase()
          .prepare(
            `SELECT provider_track_id id,provider_uri uri,title,artist,artist_id artistId,album,
             album_id albumId,duration_ms durationMs,isrc,COUNT(*) plays,MAX(occurred_at) last
             FROM listening_events WHERE connection_id=? AND occurred_at>=?
             GROUP BY provider_track_id ORDER BY plays DESC,last DESC LIMIT 2000`,
          )
          .all(connection.summary.connectionId, since) as any[]
      ).map((row) =>
        toPlaylistTrack({
          id: row.id,
          uri: row.uri,
          name: row.title,
          artists: String(row.artist)
            .split(', ')
            .map((name, index) => ({ name, ...(index ? {} : { id: row.artistId ?? undefined }) })),
          album: { id: row.albumId ?? undefined, name: row.album ?? '' },
          metadata: { durationMs: row.durationMs, isrc: row.isrc ?? undefined },
        }),
      );
    }
    case 'favorite_artists': {
      const artists = favourites(context, source);
      // Album tracks are fetched in batches of twenty albums, so this stays at a few requests.
      const perArtist = Math.min(8, Math.max(2, Math.ceil(45 / artists.length)));
      const releases = (await sampleReleases(context, artists)).map((list, index) =>
        shuffled(
          [...list]
            .sort((a, b) => Number(a.type === 'single') - Number(b.type === 'single'))
            .slice(0, 12),
          context.seed + index,
        ).slice(0, perArtist),
      );
      const albums = await tracksOf(context, releases.flat());
      const known = isDatabaseInitialized() ? knownTracks(connection.summary.connectionId) : [];
      const lists = artists.map((artist, index) => {
        const ids = new Set(releases[index]!.map((release) => release.id));
        const own = (track: PlaylistTrack) => track.artists.some((x) => x.id === artist.id);
        return shuffled(
          [
            ...albums.filter(({ release }) => ids.has(release.id)).flatMap((x) => x.tracks),
            ...known.filter(own),
          ],
          context.seed + index,
        );
      });
      return interleave(lists);
    }
    case 'new_releases': {
      const artists = favourites(context, source);
      const since = new Date((context.now ?? Date.now()) - (source.days ?? 60) * DAY)
        .toISOString()
        .slice(0, 10);
      const releases = (await sampleReleases(context, artists))
        .flat()
        .filter((release) => (release.releaseDate ?? '') >= since);
      return interleave((await tracksOf(context, releases)).map((album) => album.tracks));
    }
  }
}

function favourites({ taste }: SourceContext, source: Source) {
  const artists = taste.favouriteArtists(source.artists ?? 12).filter((artist) => artist.id);
  if (!artists.length) throw new NoFavouritesError();
  return artists;
}

export async function loadSources(
  sources: Source[],
  context: SourceContext,
): Promise<Map<Source, PlaylistTrack[]>> {
  const out = new Map<Source, PlaylistTrack[]>();
  // One after another: each source already reads several pages at once.
  let skipped: NoFavouritesError | undefined;
  for (const source of sources)
    try {
      out.set(source, await loadSource(source, context));
    } catch (error) {
      if (!(error instanceof NoFavouritesError)) throw error;
      skipped = error;
    }
  if (skipped && ![...out.values()].some((tracks) => tracks.length)) throw skipped;
  if (skipped) context.warnings?.push(skipped.message);
  return out;
}
