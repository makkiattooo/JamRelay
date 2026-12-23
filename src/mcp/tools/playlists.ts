import * as z from 'zod/v4';
import { ApiError } from '../../http/errors.js';
import { addTracks, TRACK_ENTRY } from '../../playlists/add.js';
import { analyzePlaylist, brief, compareTracks } from '../../playlists/analysis.js';
import { BUILD_SCHEMA } from '../../playlists/builder.js';
import { dedupeKey, OPERATION_SCHEMA } from '../../playlists/operations.js';
import { deleteRecipe, getRecipe, listRecipes, saveRecipe } from '../../playlists/recipes.js';
import { latestOperation, listSnapshots } from '../../playlists/snapshots.js';
import type { ProviderConnection } from '../../providers/types.js';
import { defineTool, type ToolCall } from '../tool-runtime.js';
import {
  detail,
  iso,
  limit,
  offset,
  pageOf,
  playlistView,
  providerPage,
  trackView,
} from '../views.js';
import { unsupported } from './catalog.js';
import { normalizeEntity, playlistId } from './identifiers.js';

const invalid = (message: string) => new ApiError(400, 'INVALID_ARGUMENT', message);
export const playlist = z.string().min(1).describe('Playlist ID, URI or link');
const NEW_PLAYLIST = z.strictObject({
  name: z.string().min(1).max(100),
  description: z.string().max(300).optional(),
  public: z.boolean().default(false),
});
const operations = z.array(OPERATION_SCHEMA).min(1).max(20);

async function allPlaylists(connection: ProviderConnection) {
  const items: any[] = [];
  for (let at = 0; at < 2000; at += 50) {
    const page: any = await connection.playlistRead!.listPlaylists({ limit: 50, offset: at });
    items.push(...(page?.items ?? []).filter(Boolean));
    if ((page?.items?.length ?? 0) < 50) break;
  }
  return items;
}
const read = ({ services, connection }: ToolCall, id: string) =>
  services.playlists.writer.read(playlistId(connection, id), services.playlists.target(connection));
/** A saved version (snap_…) or the current content of a playlist. */
async function content(call: ToolCall, reference: string) {
  return reference.startsWith('snap_')
    ? call.services.playlists.version(reference, call.connection).tracks
    : (await read(call, reference)).tracks;
}

export const PLAYLIST_TOOLS = [
  defineTool({
    name: 'list_playlists',
    title: 'List playlists',
    description:
      'Playlists of the user with their IDs. Use query to find one by name; start here when the user names a playlist.',
    input: {
      query: z.string().optional().describe('Name contains'),
      owned_only: z.boolean().default(false).describe('Leave out followed playlists'),
      limit: limit(50, 200),
      offset,
      detail,
    },
    run: async (args, { connection }) => {
      const view = (x: any) => playlistView(x, args.detail);
      if (!args.query && !args.owned_only && args.limit <= 50) {
        const page = await connection.playlistRead!.listPlaylists({
          limit: args.limit,
          offset: args.offset,
        });
        return providerPage(page, args, view);
      }
      let items = await allPlaylists(connection);
      if (args.owned_only) {
        if (!connection.identity) throw unsupported(connection, 'identity');
        const me = (await connection.identity.getCurrentUser()) as { id?: string };
        items = items.filter((item) => item.metadata?.ownerId === me.id);
      }
      if (args.query) {
        const query = args.query.toLocaleLowerCase();
        items = items.filter((item) => String(item.name).toLocaleLowerCase().includes(query));
      }
      return pageOf(items, args, view);
    },
  }),
  defineTool({
    name: 'get_playlist',
    title: 'Read a playlist',
    description:
      'Name, size and tracks of a playlist, with positions in order starting at offset. detail full adds album, length, release date, ISRC and versions.',
    input: {
      playlist_id: playlist,
      limit: z.number().int().min(0).max(500).default(100).describe('0 for details only'),
      offset,
      detail,
    },
    run: async (args, call) => {
      const { tracks, playlist: info } = await read(call, args.playlist_id);
      const { items, ...page } = pageOf(tracks, args, (x) => trackView(x, args.detail));
      return {
        ...playlistView({ ...info, trackCount: tracks.length }, 'full'),
        ...(args.limit ? { ...page, total: undefined, offset: args.offset, items } : {}),
      };
    },
  }),
  defineTool({
    name: 'create_playlist',
    title: 'Create a playlist',
    description:
      'Create a playlist, private unless public is true, optionally filled with tracks given as URIs or as title and artist. For playlists chosen by taste, length or rules use plan_playlist_build.',
    input: {
      ...NEW_PLAYLIST.shape,
      tracks: z.array(TRACK_ENTRY).max(1000).optional(),
      strict: z
        .boolean()
        .default(true)
        .describe('With title and artist entries: create nothing if any is unclear'),
    },
    run: async (args, { connection, services }) => {
      const create = { name: args.name, description: args.description, public: args.public };
      if (args.tracks?.length)
        return addTracks(services.playlists, services.resolver, connection, args.tracks, {
          create,
          strict: args.strict,
          skipExisting: false,
        });
      const created: any = await services.gateway.create(
        { ...create, description: args.description ?? '' },
        services.playlists.target(connection),
      );
      return {
        ok: true,
        playlist_id: created.id,
        name: created.name,
        url: created.metadata?.providerUrl,
      };
    },
  }),
  defineTool({
    name: 'update_playlist_details',
    title: 'Edit playlist details',
    description:
      'Change name, description, visibility or cover image of a playlist. The tracks stay as they are.',
    input: {
      playlist_id: playlist,
      name: z.string().min(1).max(100).optional(),
      description: z.string().min(1).max(300).optional(),
      public: z.boolean().optional(),
      collaborative: z.boolean().optional().describe('Only for playlists that are not public'),
      cover_from_album: z.string().optional().describe('Use the artwork of this album URI'),
    },
    run: async (args, { connection, services }) => {
      const id = playlistId(connection, args.playlist_id);
      const target = services.playlists.target(connection);
      const fields = Object.fromEntries(
        (['name', 'description', 'public', 'collaborative'] as const).flatMap((key) =>
          args[key] === undefined ? [] : [[key, args[key]]],
        ),
      );
      if (!Object.keys(fields).length && !args.cover_from_album)
        throw invalid('Give at least one field to change.');
      if (args.public && args.collaborative)
        throw invalid('A playlist cannot be both public and collaborative.');
      if (args.collaborative && args.public === undefined) {
        const current: any = await services.gateway.get(id, target);
        if (current?.public)
          throw invalid('This playlist is public. Set public to false to make it collaborative.');
      }
      const cover = args.cover_from_album
        ? await albumArtwork(connection, args.cover_from_album)
        : undefined;
      if (Object.keys(fields).length) await services.gateway.update(id, fields, target);
      if (cover) await services.gateway.setCover(id, cover, target);
      return {
        ok: true,
        playlist_id: id,
        changed: [...Object.keys(fields), ...(cover ? ['cover'] : [])],
      };
    },
  }),
  defineTool({
    name: 'add_tracks_to_playlist',
    title: 'Add tracks',
    description:
      'Add given tracks to a playlist right away, as URIs or as title and artist. Existing tracks stay and duplicates are skipped. More than 25 lookups run in the background and return an operation_id.',
    input: {
      playlist_id: playlist,
      tracks: z.array(TRACK_ENTRY).min(1).max(1000),
      position: z.number().int().min(0).optional().describe('Index of the first; default end'),
      skip_existing: z.boolean().default(true),
      strict: z.boolean().default(true).describe('Add nothing if any title is unclear'),
    },
    run: (args, { connection, services }) =>
      addTracks(services.playlists, services.resolver, connection, args.tracks, {
        playlistId: playlistId(connection, args.playlist_id),
        position: args.position,
        skipExisting: args.skip_existing,
        strict: args.strict,
      }),
  }),
  defineTool({
    name: 'analyze_playlist',
    title: 'Analyse a playlist',
    description:
      'Facts about a playlist: length, artists, duplicates, repeats that are too close. Sections add detail: duplicates, spacing, versions (live, remix…), taste (how well it fits the user).',
    input: {
      playlist_id: playlist,
      sections: z.array(z.enum(['duplicates', 'spacing', 'versions', 'taste'])).default([]),
      artist_gap: z.number().int().min(1).max(50).default(1).describe('Tracks between repeats'),
      limit: limit(20, 100).describe('Entries per section'),
    },
    run: async (args, call) => {
      const { tracks, playlist: info } = await read(call, args.playlist_id);
      return {
        name: info?.name,
        ...analyzePlaylist(tracks, args.sections, {
          taste: call.services.playlists.taste(call.connection),
          artistGap: args.artist_gap,
          limit: args.limit,
        }),
      };
    },
  }),
  defineTool({
    name: 'compare_playlists',
    title: 'Compare playlists',
    description:
      'What two playlists share and where they differ. Either side can also be a saved version (snap_…), which shows what changed since.',
    input: {
      a: z.string().min(1).describe('Playlist or version ID'),
      b: z.string().min(1).describe('Playlist or version ID'),
      match: z
        .enum(['exact', 'recording'])
        .default('exact')
        .describe('recording: the same performance on another release counts as equal'),
      limit: limit(25, 200).describe('Tracks per list'),
    },
    run: async (args, call) => {
      const [a, b] = [await content(call, args.a), await content(call, args.b)];
      const list = (tracks: typeof a) => ({
        total: tracks.length,
        items: tracks.slice(0, args.limit).map(brief),
      });
      if (args.match === 'exact') {
        const diff = compareTracks(a, b);
        return {
          a: a.length,
          b: b.length,
          shared: diff.unchanged,
          moved: diff.moved,
          only_a: list(diff.removed),
          only_b: list(diff.added),
        };
      }
      const keys = (tracks: typeof a) => new Set(tracks.map((x) => dedupeKey(x, 'recording')));
      const [inA, inB] = [keys(a), keys(b)];
      return {
        a: a.length,
        b: b.length,
        shared: [...inA].filter((key) => inB.has(key)).length,
        only_a: list(a.filter((x) => !inB.has(dedupeKey(x, 'recording')))),
        only_b: list(b.filter((x) => !inA.has(dedupeKey(x, 'recording')))),
      };
    },
  }),
  defineTool({
    name: 'plan_playlist_edit',
    title: 'Plan a playlist edit',
    description:
      'Preview any change to the tracks of a playlist: dedupe, remove, keep, limit, sort, shuffle, space, move, add, set, trim, extend, refresh. Operations run in the given order and later ones win, so sort before space. Returns a plan_id with the exact changes and any constraint that cannot be met. Nothing is written until apply_plan.',
    input: {
      playlist_id: playlist,
      operations: operations.optional(),
      recipe: z.string().optional().describe('Saved recipe name instead of operations'),
      seed: z.number().int().min(0).optional().describe('Repeat a random result'),
      copy_to: NEW_PLAYLIST.optional().describe('Write the result to a new playlist instead'),
      allow_empty: z.boolean().default(false),
    },
    run: (args, { connection, services }) => {
      if (Boolean(args.operations) === Boolean(args.recipe))
        throw invalid('Give either operations or recipe.');
      const recipe = args.recipe ? getRecipe(args.recipe) : undefined;
      if (recipe && !recipe.operations.length)
        throw invalid('This recipe has no operation that can run. Save it again.');
      return services.playlists.previewEdit(
        connection,
        playlistId(connection, args.playlist_id),
        args.operations ?? recipe!.operations,
        { seed: args.seed, allowEmpty: args.allow_empty, copyTo: args.copy_to },
      );
    },
  }),
  defineTool({
    name: 'plan_playlist_build',
    title: 'Plan a new playlist',
    description:
      'Compose a playlist from sources such as favourite artists, top or saved tracks, albums, playlists or history, with length, share of new music, limits per artist, exclusions and order. Presets: daily_mix, favorites, discovery, rediscover, deep_cuts, new_releases. Give name for a new playlist, or playlist_id to replace or extend one. Returns a plan_id; nothing is written until apply_plan.',
    input: {
      ...BUILD_SCHEMA,
      name: z.string().min(1).max(100).optional(),
      description: z.string().max(300).optional(),
      public: z.boolean().optional(),
      playlist_id: playlist.optional(),
      mode: z.enum(['replace', 'append']).optional().describe('With playlist_id; default append'),
    },
    run: ({ connection_id: _, ...args }: any, { connection, services }) => {
      const { name, description, public: isPublic, playlist_id, mode, ...build } = args;
      if (Boolean(name) === Boolean(playlist_id))
        throw invalid('Give either name for a new playlist or playlist_id for an existing one.');
      if (name && mode) throw invalid('mode needs playlist_id.');
      if (playlist_id && (description !== undefined || isPublic !== undefined))
        throw invalid('description and public need name.');
      return services.playlists.previewBuild(connection, build, {
        mode: mode ?? 'append',
        ...(name
          ? { create: { name, description, public: isPublic ?? false } }
          : { playlistId: playlistId(connection, playlist_id) }),
      });
    },
  }),
  defineTool({
    name: 'plan_playlist_split',
    title: 'Plan splitting a playlist',
    description:
      'Divide a playlist into new playlists, one per name. balanced gives parts of equal length with artists spread out; order cuts it into consecutive parts. The original stays. Returns one plan per part for apply_plan.',
    input: {
      playlist_id: playlist,
      names: z.array(z.string().min(1).max(100)).min(2).max(20),
      by: z.enum(['balanced', 'order']).default('balanced'),
      public: z.boolean().default(false),
    },
    run: async (args, { connection, services }) => ({
      plans: await services.playlists.previewSplit(
        connection,
        playlistId(connection, args.playlist_id),
        args.names,
        args.by,
        args.public,
      ),
    }),
  }),
  defineTool({
    name: 'get_playlist_versions',
    title: 'Playlist versions',
    description:
      'Saved versions of a playlist, newest first. JamRelay saves one before and after each of its changes. Also says whether the playlist was changed elsewhere since.',
    input: { playlist_id: playlist, limit: limit(20, 100), offset },
    run: async (args, { connection, services }) => {
      const id = playlistId(connection, args.playlist_id);
      const { provider, connection_id } = services.playlists.target(connection);
      const { total, items } = listSnapshots(id, connection_id, args.limit, args.offset);
      const last = latestOperation(id, connection_id, provider);
      const newest = args.offset ? undefined : items[0]?.revision;
      const now: any = newest ? await services.gateway.get(id, { provider, connection_id }) : null;
      const revision = now?.metadata?.providerSnapshotId;
      return {
        ...providerPage({ total, items }, args, (item) => ({
          version_id: item.id,
          tracks: item.tracks,
          reason: item.reason,
          saved: iso(item.createdAt),
        })),
        last_change: last
          ? { operation: last.operation, at: iso(last.created_at), undo: last.before_snapshot_id }
          : null,
        ...(revision ? { changed_since_latest_version: revision !== newest } : {}),
      };
    },
  }),
  defineTool({
    name: 'save_playlist_version',
    title: 'Save a playlist version',
    description:
      'Save the current content of a playlist to return to later. Not needed before JamRelay changes, which save one themselves.',
    input: { playlist_id: playlist, note: z.string().max(200).optional() },
    run: async (args, call) => {
      const { connection, services } = call;
      const id = playlistId(connection, args.playlist_id);
      const { writer } = services.playlists;
      const target = services.playlists.target(connection);
      const current = await writer.read(id, target, { fresh: true });
      const version = writer.save(id, target, current, args.note ?? 'saved by request');
      if (!version) throw new Error('state_database_required');
      return { ok: true, version_id: version, tracks: current.tracks.length };
    },
  }),
  defineTool({
    name: 'plan_playlist_restore',
    title: 'Plan a restore or undo',
    description:
      'Preview going back to a saved version. Without version_id it undoes the last change made by JamRelay. Returns a plan_id; nothing is written until apply_plan.',
    input: { playlist_id: playlist, version_id: z.string().optional() },
    run: (args, { connection, services }) =>
      services.playlists.previewRestore(
        connection,
        playlistId(connection, args.playlist_id),
        args.version_id,
      ),
  }),
  defineTool({
    name: 'manage_recipes',
    title: 'Playlist recipes',
    description:
      'Save a list of plan_playlist_edit operations under a name to reuse on any playlist. Actions: list, get, save (replaces the same name), delete.',
    input: {
      action: z.enum(['list', 'get', 'save', 'delete']),
      name: z.string().min(1).max(100).optional(),
      description: z.string().max(300).optional(),
      operations: z
        .array(z.looseObject({ op: z.string() }))
        .min(1)
        .max(20)
        .optional()
        .describe('save: same format as in plan_playlist_edit'),
    },
    run: ({ action, name, description, operations: list }) => {
      if (action !== 'save' && (list || description !== undefined))
        throw invalid(`${action} does not take operations or description.`);
      if (action === 'list') {
        if (name) throw invalid('list does not take name.');
        return {
          items: listRecipes().map((recipe) => ({
            name: recipe.name,
            description: recipe.description,
            operations: recipe.operations.map((x) => x.op),
          })),
        };
      }
      if (!name) throw invalid(`${action} needs name.`);
      if (action === 'get') return getRecipe(name);
      if (action === 'delete') return { ok: true, ...deleteRecipe(name) };
      if (!list) throw invalid('save needs operations.');
      const parsed = operations.safeParse(list);
      if (!parsed.success) throw invalid(z.prettifyError(parsed.error).slice(0, 500));
      return { ok: true, ...saveRecipe({ name, description, operations: parsed.data }) };
    },
  }),
];

const MAX_COVER_BYTES = 192 * 1024; // 256 KB once encoded
/** Artwork comes only from the image host of the provider, never from a given address. */
async function albumArtwork(connection: ProviderConnection, reference: string) {
  const { id } = normalizeEntity(connection, reference, 'album');
  const album = (await connection.catalog?.getAlbums?.([id]))?.[0];
  const url = String(album?.metadata?.imageUrl ?? '');
  if (!/^https:\/\/i\.scdn\.co\/image\/[A-Za-z0-9]+$/.test(url))
    throw new ApiError(404, 'ARTWORK_NOT_FOUND', 'This album has no usable artwork.');
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  const image = Buffer.from(await response.arrayBuffer());
  if (!response.ok || image[0] !== 0xff || image[1] !== 0xd8 || image.length > MAX_COVER_BYTES)
    throw new ApiError(502, 'ARTWORK_UNUSABLE', 'The artwork is not a JPEG of suitable size.');
  return image.toString('base64');
}
