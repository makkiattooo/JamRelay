import * as z from 'zod/v4';
import { collectRecordings, compareCollection } from '../../catalog/collection.js';
import {
  getAlbumsWithTracks,
  getDiscography,
  primaryEditions,
  RELEASE_TYPES,
} from '../../catalog/discography.js';
import { ApiError } from '../../http/errors.js';
import { normalizeText } from '../../music/normalize.js';
import { VERSION_KINDS } from '../../music/versions.js';
import { alternative, resolveQueries, TRACK_QUERY } from '../../playlists/add.js';
import { normalizeEntity } from './identifiers.js';
import type { CatalogSearchType } from '../../providers/capabilities.js';
import { CapabilityUnavailableError } from '../../providers/errors.js';
import type { ProviderConnection } from '../../providers/types.js';
import { defineTool } from '../tool-runtime.js';
import {
  albumView,
  artistView,
  detail,
  limit,
  offset,
  pageOf,
  playlistView,
  rawTrackView,
  releaseView,
  trackView,
} from '../views.js';

export const unsupported = (connection: ProviderConnection, capability: string) =>
  new CapabilityUnavailableError(
    capability,
    connection.summary.provider,
    connection.summary.connectionId,
  );

type FoundArtist = { id: string; key: string; name: string; same_name?: unknown[] };

/** Accepts an ID, URI, link or name. A name has to match exactly; near misses are offered. */
export async function findArtist(
  connection: ProviderConnection,
  reference: string,
): Promise<FoundArtist> {
  const catalog = connection.catalog!;
  if (/[:/]/.test(reference) || /^[A-Za-z0-9]{22}$/.test(reference)) {
    const { id } = normalizeEntity(connection, reference, 'artist');
    const artist = (await catalog.getArtist?.(id)) as any;
    if (!artist) throw new ApiError(404, 'ARTIST_NOT_FOUND', `No artist ${reference}.`);
    return { id, key: normalizeText(artist.name), name: artist.name };
  }
  if (!catalog.searchArtists) throw unsupported(connection, 'catalog');
  const found = (await catalog.searchArtists(reference, { limit: 10 })) as any[];
  const wanted = normalizeText(reference);
  const exact = found.filter((artist) => normalizeText(artist.name) === wanted);
  if (!exact.length)
    throw new ApiError(404, 'ARTIST_NOT_FOUND', `No artist is called exactly "${reference}".`, {
      candidates: found.slice(0, 5).map(artistView),
    });
  return {
    id: exact[0].id,
    key: wanted,
    name: exact[0].name,
    ...(exact.length > 1 ? { same_name: exact.slice(1).map(artistView) } : {}),
  };
}
const artistInfo = ({ id: _, key: __, ...rest }: FoundArtist) => rest;
const releaseTypes = z.array(z.enum(RELEASE_TYPES)).min(1);

export const CATALOG_TOOLS = [
  defineTool({
    name: 'search',
    title: 'Search the music catalog',
    description:
      'Search tracks, albums, artists or playlists. Use for browsing and discovery; to turn known titles into exact tracks use resolve_tracks.',
    input: {
      query: z.string().max(200).optional().describe('Free text; optional when a filter is given'),
      types: z
        .array(z.enum(['track', 'album', 'artist', 'playlist']))
        .min(1)
        .default(['track']),
      artist: z.string().optional(),
      album: z.string().optional(),
      year: z
        .string()
        .regex(/^\d{4}(-\d{4})?$/)
        .optional()
        .describe('1994 or 1990-1999'),
      genre: z.string().optional(),
      limit: limit(10, 50).describe('Per type'),
      offset,
      detail,
    },
    run: async (args, { connection }) => {
      const quoted = (value: string) => `"${value.replaceAll('"', '')}"`;
      const filters = (['artist', 'album', 'year', 'genre'] as const).flatMap((key) =>
        args[key] ? [`${key}:${key === 'year' ? args[key] : quoted(args[key]!)}`] : [],
      );
      const query = [args.query, ...filters].filter(Boolean).join(' ');
      if (!query) throw new ApiError(400, 'INVALID_ARGUMENT', 'Give a query or a filter.');
      const catalog = connection.catalog!;
      const types = args.types as CatalogSearchType[];
      const page = { limit: args.limit, offset: args.offset };
      const view = {
        track: (x: unknown) => rawTrackView(x, args.detail),
        album: albumView,
        artist: artistView,
        playlist: (x: unknown) => playlistView(x, args.detail),
      };
      if (!catalog.search) {
        // Simple providers search plain text for tracks only.
        if (filters.length || types.some((type) => type !== 'track') || args.offset)
          throw unsupported(connection, 'catalog');
        return { tracks: { items: (await catalog.searchTracks(query, page)).map(view.track) } };
      }
      // The provider returns at most 10 per request.
      const result: Record<string, unknown> = {};
      const pages: Awaited<ReturnType<NonNullable<typeof catalog.search>>>[] = [];
      for (let at = 0; at < args.limit; at += 10)
        pages.push(
          await catalog.search(query, {
            types,
            limit: Math.min(10, args.limit - at),
            offset: args.offset + at,
            bestMatch: at === 0 && args.offset === 0,
          }),
        );
      const best = pages[0]?.best;
      if (best && types.length > 1)
        result.best_match = {
          type: best.type,
          ...view[best.type as CatalogSearchType](best.item as any),
        };
      for (const type of types) {
        const items = pages.flatMap((x) => (x[type]?.items ?? []) as unknown[]);
        const total = pages[0]?.[type]?.total;
        const next = args.offset + args.limit;
        result[`${type}s`] = {
          total,
          items: items.map(view[type] as (x: unknown) => unknown),
          ...(total !== undefined && next < Math.min(total, 1000) ? { next_offset: next } : {}),
        };
      }
      return result;
    },
  }),
  defineTool({
    name: 'resolve_tracks',
    title: 'Find exact tracks',
    description:
      'Turn titles and artists into exact track URIs, with confidence and reasons. Never guesses: unclear cases come back as "ambiguous" with alternatives. Prefers the original recording unless version says otherwise. Changes nothing.',
    input: {
      tracks: z.array(z.strictObject(TRACK_QUERY)).min(1).max(100),
      fresh: z
        .boolean()
        .default(false)
        .describe('Search again instead of using remembered answers'),
    },
    run: async ({ tracks, fresh }, { connection, services }) => {
      const found = await resolveQueries(connection, services.resolver, tracks, { fresh });
      const items = found.map((result, index) => {
        const match = result.match as any;
        const best = result.candidates?.[0] as any;
        const matched = result.status === 'matched';
        return {
          title: match && matched ? match.name : tracks[index]!.title,
          artist: match && matched ? alternative(match).artist : tracks[index]!.artist,
          status: result.status,
          ...(matched
            ? {
                uri: result.uri,
                album: match?.album?.name,
                confidence: result.confidence,
                reasons: best?.reasons ?? [`remembered (${result.source})`],
              }
            : { alternatives: (result.candidates ?? []).slice(0, 5).map(alternative) }),
        };
      });
      return {
        matched: items.filter((item) => item.status === 'matched').length,
        requested: items.length,
        items,
      };
    },
  }),
  defineTool({
    name: 'get_catalog_items',
    title: 'Look up tracks, albums and artists',
    description:
      'Details for known tracks, albums or artists by URI or link, up to 100 at once and mixed. Set include_tracks to list the tracks of albums.',
    input: {
      uris: z.array(z.string().min(1)).min(1).max(100).describe('spotify:track:…, album or artist'),
      include_tracks: z.boolean().default(false).describe('Albums only, up to 20 albums'),
    },
    run: async ({ uris, include_tracks }, { connection }) => {
      const catalog = connection.catalog!;
      const refs = uris.map((uri) => normalizeEntity(connection, uri));
      const of = (type: string) => refs.filter((ref) => ref.type === type).map((ref) => ref.id);
      const wrong = refs.find((ref) => !['track', 'album', 'artist'].includes(ref.type));
      if (wrong)
        throw new ApiError(400, 'INVALID_ARGUMENT', `${wrong.type} is not supported here.`);
      if (include_tracks && (!of('album').length || of('album').length > 20))
        throw new ApiError(400, 'INVALID_ARGUMENT', 'include_tracks needs 1 to 20 albums.');
      const byId = new Map<string, unknown>();
      const load = async (
        type: 'track' | 'album' | 'artist',
        read: ((ids: string[]) => Promise<any[]>) | undefined,
        view: (x: any) => unknown,
      ) => {
        const ids = [...new Set(of(type))];
        if (!ids.length) return;
        if (!read) throw unsupported(connection, 'catalog');
        (await read(ids)).forEach((item, index) => {
          if (item) byId.set(`${type}:${ids[index]}`, { type, ...(view(item) as object) });
        });
      };
      await load(
        'track',
        catalog.getTracks?.bind(catalog) ??
          ((ids) => Promise.all(ids.map((id) => catalog.getTrack(id)))),
        (x) => rawTrackView(x, 'full'),
      );
      await load('artist', catalog.getArtists?.bind(catalog), artistView);
      if (include_tracks) {
        for (const { release, tracks } of await getAlbumsWithTracks(connection, of('album')))
          byId.set(`album:${release.id}`, {
            ...releaseView(release),
            artist: release.artist,
            track_list: tracks.map((track) => trackView(track)),
          });
      } else
        await load('album', catalog.getAlbums?.bind(catalog), (x) => ({
          ...albumView(x),
          label: x.metadata?.label,
        }));
      const missing = refs.filter((ref) => !byId.has(`${ref.type}:${ref.id}`));
      return {
        items: refs.flatMap((ref) => byId.get(`${ref.type}:${ref.id}`) ?? []),
        ...(missing.length ? { not_found: missing.map((ref) => ref.uri) } : {}),
      };
    },
  }),
  defineTool({
    name: 'get_discography',
    title: 'Discography',
    description:
      'All releases of an artist, newest first, sorted into album, ep, single, compilation and appears_on. By default one edition per release: deluxe and remastered variants are folded into the original.',
    input: {
      artist: z.string().min(1).describe('Name, URI or ID'),
      types: releaseTypes.default(['album', 'ep', 'single']),
      all_editions: z.boolean().default(false).describe('List deluxe, live, remaster separately'),
      limit: limit(50, 200),
      offset,
      fresh: z.boolean().default(false).describe('Skip the one-day cache'),
    },
    run: async (args, { connection }) => {
      const artist = await findArtist(connection, args.artist);
      const all = await getDiscography(connection, artist.id, {
        appearances: args.types.includes('appears_on'),
        fresh: args.fresh,
      });
      const wanted = all.filter((release) => args.types.includes(release.type));
      const releases = args.all_editions ? wanted : primaryEditions(wanted);
      const counts: Record<string, number> = {};
      for (const release of releases) counts[release.type] = (counts[release.type] ?? 0) + 1;
      return {
        artist: artist.name,
        artist_uri: normalizeEntity(connection, artist.id, 'artist').uri,
        ...artistInfo(artist),
        counts,
        ...(args.all_editions ? {} : { folded_editions: wanted.length - releases.length }),
        ...pageOf(releases, args, releaseView),
      };
    },
  }),
  defineTool({
    name: 'check_collection',
    title: 'Check an artist collection',
    description:
      'What is missing from a collection of an artist: which unique recordings, and which releases are incomplete. Compares with saved tracks and albums, or with given playlists. A song owned from the album also counts for its single.',
    input: {
      artist: z.string().min(1).describe('Name, URI or ID'),
      playlist_ids: z
        .array(z.string())
        .min(1)
        .max(20)
        .optional()
        .describe('Compare with these instead of the library'),
      types: releaseTypes.default(['album', 'ep', 'single']),
      all_editions: z.boolean().default(false),
      exclude_versions: z.array(z.enum(VERSION_KINDS)).optional(),
      limit: limit(50, 200).describe('Missing tracks and releases to list'),
      offset,
    },
    run: async (args, { connection, services }) => {
      const artist = await findArtist(connection, args.artist);
      const collection = await collectRecordings(connection, artist, {
        types: args.types,
        allEditions: args.all_editions,
        excludeVersions: args.exclude_versions,
      });
      const owned = args.playlist_ids
        ? await services.playlists.loadTracks(connection, {
            type: 'playlist',
            ids: args.playlist_ids,
          })
        : [
            ...(await services.playlists.loadTracks(connection, { type: 'saved_tracks' })),
            ...(await services.playlists.loadTracks(connection, { type: 'saved_albums' })),
          ];
      const { have, missing, releases } = compareCollection(collection, owned);
      const incomplete = releases.filter((release) => release.have < release.total);
      return {
        ...artistInfo(artist),
        compared_with: args.playlist_ids ? 'playlists' : 'library',
        recordings: {
          unique: collection.recordings.length,
          have: have.length,
          missing: missing.length,
        },
        releases: { total: releases.length, complete: releases.length - incomplete.length },
        ...(collection.truncated ? { truncated: 'Only the first 200 releases were checked.' } : {}),
        missing: pageOf(missing, args, (track) => ({ ...trackView(track), album: track.album })),
        incomplete_releases: incomplete.slice(args.offset, args.offset + args.limit).map((x) => ({
          uri: x.release.uri,
          title: x.release.title,
          type: x.release.type,
          have: x.have,
          total: x.total,
        })),
      };
    },
  }),
  defineTool({
    name: 'remember_track',
    title: 'Remember a track choice',
    description:
      'Store which track a title and artist mean, after the user picked one. resolve_tracks and adding by title use it from then on. Refused when the track has a different title or artist.',
    input: {
      track: z.string().min(1).describe('Track URI or ID'),
      title: z.string().min(1),
      artist: z.string().min(1),
      album: z.string().optional(),
    },
    run: async ({ track, ...query }, { services }) => {
      const result = await services.resolver.rememberTrack({ track_id: track, ...query });
      return { ok: true, uri: result.uri, ...query };
    },
  }),
];
