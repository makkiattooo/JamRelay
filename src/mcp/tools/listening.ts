import * as z from 'zod/v4';
import { ApiError } from '../../http/errors.js';
import type { PlaybackAction } from '../../providers/capabilities.js';
import { toPlaylistTrack } from '../../playlists/normalize.js';
import { SOURCE_SCHEMA } from '../../playlists/sources.js';
import type { PlaylistTrack } from '../../playlists/types.js';
import { historyCoverage, historyWindow, listPlays, rankPlays } from '../../taste/history.js';
import { artistNeighbours, knownTracks, rankNext } from '../../taste/next.js';
import { listPreferences, removePreference, setPreference } from '../../taste/preferences.js';
import { ANALYTICS_GROUPS, listeningReport } from '../../analytics/report.js';
import { telemetryStats } from '../../telemetry/stats.js';
import { syncStatus } from '../../taste/sync.js';
import { defineTool, type ToolCall } from '../tool-runtime.js';
import {
  albumView,
  artistView,
  clock,
  detail,
  iso,
  limit,
  offset,
  providerPage,
  rawTrackView,
  trackView,
} from '../views.js';
import { unsupported } from './catalog.js';
import { normalizeEntity } from './identifiers.js';

const DAY = 86_400_000;
const invalid = (message: string) => new ApiError(400, 'INVALID_ARGUMENT', message);
const deviceId = z.string().optional().describe('From get_playback include devices');
const nowPlaying = (item: any) =>
  !item
    ? null
    : item.type === 'episode'
      ? { uri: item.uri, title: item.name, type: 'episode' }
      : rawTrackView(item);

/** What each action takes. Anything else is refused, because it would do nothing. */
const ACTIONS: Record<PlaybackAction, { needs?: string; allows?: string[] }> = {
  play: { allows: ['uris', 'context_uri', 'start_at', 'position_ms'] },
  pause: {},
  next: {},
  previous: {},
  seek: { needs: 'position_ms' },
  volume: { needs: 'volume_percent' },
  shuffle: { needs: 'shuffle' },
  repeat: { needs: 'repeat' },
  transfer: { needs: 'device_id', allows: ['start_playing'] },
};

async function refreshHistory({ connection, services }: ToolCall) {
  try {
    await services.taste.refreshHistory(connection);
    return {};
  } catch (error) {
    return {
      warning: `The latest plays could not be fetched: ${error instanceof Error ? error.message : 'unknown error'}`,
    };
  }
}

export const LISTENING_TOOLS = [
  defineTool({
    name: 'get_playback',
    title: 'What is playing',
    description:
      'Current track, progress, device, shuffle and repeat. Add devices or queue to include when needed.',
    input: { include: z.array(z.enum(['devices', 'queue'])).default([]) },
    run: async ({ include }, { connection, services }) => {
      const playback = connection.playback!;
      const state: any = await playback.getPlaybackState();
      if (include.includes('queue') && !playback.getQueue)
        throw unsupported(connection, 'playback');
      if (include.includes('devices') && !playback.getDevices)
        throw unsupported(connection, 'playback');
      const playlist = /^spotify:playlist:(\w+)$/.exec(state?.context?.uri ?? '')?.[1];
      if (playlist && state.item && connection.playlistRead)
        // Only a bookmark for resuming chapters; playback info must not depend on it.
        await services
          .chapters(connection)
          .trackProgress(playlist, String(state.item.metadata?.providerUri))
          .catch(() => undefined);
      return {
        playing: Boolean(state?.isPlaying),
        track: nowPlaying(state?.item),
        ...(state?.item
          ? {
              progress: clock(state.progressMs),
              length: clock(state.item.metadata?.durationMs),
            }
          : {}),
        context: state?.context?.uri ?? null,
        shuffle: state?.shuffleState ?? null,
        repeat: state?.repeatState ?? null,
        device: state?.device ? { id: state.device.id, name: state.device.name } : null,
        ...(include.includes('devices') ? { devices: await playback.getDevices!() } : {}),
        ...(include.includes('queue')
          ? { queue: (await playback.getQueue!()).items.map(nowPlaying) }
          : {}),
      };
    },
  }),
  defineTool({
    name: 'control_playback',
    title: 'Control playback',
    description:
      'Play, pause, next, previous, seek, volume, shuffle, repeat, or transfer to another device. play without uris or context_uri resumes. Needs Spotify Premium and an active device.',
    input: {
      action: z.enum(Object.keys(ACTIONS) as [PlaybackAction, ...PlaybackAction[]]),
      uris: z.array(z.string()).min(1).max(100).optional().describe('play: tracks to play'),
      context_uri: z.string().optional().describe('play: playlist, album or artist URI'),
      start_at: z.number().int().min(0).optional().describe('play: index in uris or context'),
      position_ms: z.number().int().min(0).optional().describe('seek, play'),
      volume_percent: z.number().int().min(0).max(100).optional(),
      shuffle: z.boolean().optional(),
      repeat: z.enum(['off', 'track', 'context']).optional(),
      start_playing: z.boolean().optional().describe('transfer'),
      device_id: deviceId,
    },
    run: async ({ action, ...args }, { connection }) => {
      const { needs, allows = [] } = ACTIONS[action];
      const given = Object.entries(args).filter(([, value]) => value !== undefined);
      for (const [key] of given)
        if (!['device_id', 'connection_id', needs, ...allows].includes(key))
          throw invalid(`${action} does not take ${key}.`);
      if (needs && (args as Record<string, unknown>)[needs] === undefined)
        throw invalid(`${action} needs ${needs}.`);
      if (args.uris && args.context_uri) throw invalid('Give uris or context_uri, not both.');
      if (args.start_at !== undefined && !args.uris && !args.context_uri)
        throw invalid('start_at needs uris or context_uri.');
      const command = {
        device_id: args.device_id,
        ...(args.uris
          ? { uris: args.uris.map((uri) => normalizeEntity(connection, uri, 'track').uri) }
          : {}),
        ...(args.context_uri
          ? { context_uri: normalizeEntity(connection, args.context_uri).uri }
          : {}),
        ...(args.start_at === undefined ? {} : { offset: { position: args.start_at } }),
        ...(args.position_ms === undefined ? {} : { position_ms: args.position_ms }),
        ...(args.volume_percent === undefined ? {} : { volume_percent: args.volume_percent }),
        ...(args.shuffle === undefined ? {} : { shuffle: args.shuffle }),
        ...(args.repeat === undefined ? {} : { repeat: args.repeat }),
        ...(args.start_playing === undefined ? {} : { play: args.start_playing }),
      };
      try {
        await connection.playback!.controlPlayback(action, command);
      } catch (error) {
        // Spotify answers 403 to "pause" when paused and to "play" when playing.
        const wanted = action === 'pause' ? false : action === 'play' ? true : undefined;
        const plain = !args.uris && !args.context_uri && args.position_ms === undefined;
        if ((error as { status?: number }).status !== 403 || wanted === undefined || !plain)
          throw error;
        const state: any = await connection.playback!.getPlaybackState();
        if (state?.isPlaying !== wanted) throw error;
        return { ok: true, action, note: `It was already ${wanted ? 'playing' : 'paused'}.` };
      }
      return { ok: true, action };
    },
  }),
  defineTool({
    name: 'add_to_queue',
    title: 'Add to the queue',
    description:
      'Add up to 20 tracks to the end of the playback queue, in order. Spotify has no way to remove or reorder queued tracks. Needs Premium and an active device.',
    input: { uris: z.array(z.string()).min(1).max(20), device_id: deviceId },
    run: async ({ uris, device_id }, { connection }) => {
      if (!connection.playback!.addToQueue) throw unsupported(connection, 'playback');
      const tracks = uris.map((uri) => normalizeEntity(connection, uri, 'track').uri);
      let added = 0;
      try {
        for (const uri of tracks) {
          await connection.playback!.addToQueue(uri, device_id);
          added++;
        }
      } catch (error) {
        if (!added) throw error;
        return {
          ok: false,
          added,
          not_added: tracks.slice(added),
          reason: error instanceof Error ? error.message : 'failed',
        };
      }
      return { ok: true, added };
    },
  }),
  defineTool({
    name: 'get_library',
    title: 'Saved music',
    description: 'Saved tracks, saved albums or followed artists of the user, newest first.',
    input: { type: z.enum(['tracks', 'albums', 'artists']), limit: limit(50, 200), offset, detail },
    run: async (args, { connection }) => {
      const library = connection.library!;
      const items: any[] = [];
      let total: number | undefined;
      const end = args.offset + args.limit;
      if (args.type === 'artists') {
        if (!library.listFollowedArtists) throw unsupported(connection, 'library');
        let after: string | undefined;
        do {
          const page = await library.listFollowedArtists({ limit: 50, after });
          items.push(...page.items);
          total = page.total;
          after = page.next ?? undefined;
        } while (after && items.length < end);
        items.splice(0, args.offset);
        items.splice(args.limit);
      } else {
        if (args.type === 'albums' && !library.listSavedAlbums)
          throw unsupported(connection, 'library');
        for (let at = args.offset; at < end; at += 50) {
          const options = { limit: Math.min(50, end - at), offset: at };
          const page: any = await (args.type === 'tracks'
            ? library.listSavedTracks(options)
            : library.listSavedAlbums!(options));
          items.push(...(page?.items ?? []));
          total = page?.total;
          if ((page?.items?.length ?? 0) < options.limit) break;
        }
      }
      const added = (item: any) => ({ added_at: item.addedAt?.slice(0, 10) });
      return providerPage({ items, total }, args, (item) =>
        args.type === 'artists'
          ? artistView(item)
          : args.type === 'albums'
            ? { ...albumView(item.album), ...added(item) }
            : { ...rawTrackView(item, args.detail), ...added(item) },
      );
    },
  }),
  defineTool({
    name: 'check_library',
    title: 'Check saved items',
    description: 'Whether tracks, albums or artists are saved or followed by the user.',
    input: { uris: z.array(z.string()).min(1).max(200) },
    run: async ({ uris }, { connection }) => {
      const library = connection.library!;
      const refs = uris.map((uri) => normalizeEntity(connection, uri));
      const saved = library.containsItems
        ? await library.containsItems(refs.map((ref) => ref.uri))
        : library.checkSavedTracks
          ? ((await library.checkSavedTracks(refs.map((ref) => ref.id))) as boolean[])
          : undefined;
      if (!saved) throw unsupported(connection, 'library');
      return {
        saved: refs.filter((_, index) => saved[index]).map((ref) => ref.uri),
        not_saved: refs.filter((_, index) => !saved[index]).map((ref) => ref.uri),
      };
    },
  }),
  defineTool({
    name: 'update_library',
    title: 'Save or remove from the library',
    description:
      'Save or remove tracks and albums, follow or unfollow artists. Takes effect at once; saving what is already saved changes nothing.',
    input: { action: z.enum(['save', 'remove']), uris: z.array(z.string()).min(1).max(200) },
    run: async ({ action, uris }, { connection }) => {
      const library = connection.library!;
      const refs = uris.map((uri) => normalizeEntity(connection, uri));
      const bad = refs.find((ref) => !['track', 'album', 'artist'].includes(ref.type));
      if (bad) throw invalid(`${bad.type} cannot be saved here.`);
      const all = refs.map((ref) => ref.uri);
      if (library.saveItems && library.removeItems)
        await (action === 'save' ? library.saveItems(all) : library.removeItems(all));
      else {
        if (refs.some((ref) => ref.type !== 'track')) throw unsupported(connection, 'library');
        const ids = refs.map((ref) => ref.id);
        await (action === 'save' ? library.saveTracks(ids) : library.removeTracks(ids));
      }
      return { ok: true, action, items: refs.length };
    },
  }),
  defineTool({
    name: 'get_listening_history',
    title: 'Listening history',
    description:
      'Observed plays, rankings and calendar buckets. Sync walks available Spotify history pages; coverage reports limitations, not completeness. Use view analytics for local advanced rankings, measured imported time, full-track estimates and activity. Legacy telemetry is read-only.',
    input: {
      group_by: z.enum(['none', ...ANALYTICS_GROUPS, 'device']).default('none'),
      view: z
        .enum(['history', 'analytics', 'telemetry'])
        .default('history')
        .describe('Provider history, local analytics or archived telemetry'),
      analytics_source: z
        .enum(['combined', 'history', 'imported'])
        .default('combined')
        .describe('Combined uses complete imported batch ranges in preference to API records'),
      analytics_sort: z
        .enum(['plays', 'time'])
        .default('plays')
        .describe('Rank by records or total available listening time (measured plus estimated)'),
      min_imported_ms: z
        .number()
        .int()
        .min(0)
        .max(86400000)
        .default(0)
        .describe('Minimum duration of imported records only'),
      since: z.iso
        .datetime({ offset: true })
        .optional()
        .describe('Inclusive ISO timestamp with UTC offset'),
      until: z.iso
        .datetime({ offset: true })
        .optional()
        .describe('Exclusive ISO timestamp with UTC offset'),
      refresh: z
        .boolean()
        .default(true)
        .describe('Fetch new plays; false reads only the stored database'),
      time_zone: z
        .string()
        .max(100)
        .optional()
        .describe(
          'IANA time zone for calendar buckets; analytics defaults to configured zone, history UTC',
        ),
      artist_credit: z
        .enum(['all', 'primary'])
        .default('all')
        .describe('Credit all artists or only the primary artist'),
      track_grouping: z
        .enum(['recording', 'release'])
        .default('recording')
        .describe('Consolidate known recordings or count exact release IDs'),
      days: z.number().int().min(1).max(3650).optional().describe('Only the last days'),
      artist: z.string().optional().describe('Name contains'),
      track: z.string().optional().describe('URI, or title contains'),
      limit: limit(20, 200),
      offset,
    },
    run: async (args, call) => {
      if (args.days !== undefined && args.since !== undefined)
        throw invalid('Use days or since, not both.');
      const until = args.until ? Date.parse(args.until) : undefined;
      const since = args.since
        ? Date.parse(args.since)
        : args.days
          ? (until ?? Date.now()) - args.days * DAY
          : undefined;
      if (since !== undefined && until !== undefined && since >= until)
        throw invalid('since must be earlier than until.');
      const zone =
        args.time_zone ??
        (args.view === 'analytics' ? process.env.JAMRELAY_ANALYTICS_TIME_ZONE : undefined) ??
        'UTC';
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
      } catch {
        throw invalid('Invalid IANA time zone.');
      }
      const { connectionId } = call.connection.summary;
      const filter = {
        connectionId,
        since,
        until,
        artistCredit: args.artist_credit,
        trackGrouping: args.track_grouping,
        timeZone: zone,
        artist: args.artist,
        track: args.track,
        limit: args.limit,
        offset: args.offset,
      };
      if (args.view === 'analytics') {
        if (args.group_by === 'device')
          throw invalid('Use platform grouping for imported device platforms.');
        return listeningReport({
          ...filter,
          group: args.group_by === 'none' ? 'track' : args.group_by,
          source: args.analytics_source,
          sort: args.analytics_sort,
          minMs: args.min_imported_ms,
        });
      }
      if (args.view === 'telemetry') {
        if (
          !['none', 'track', 'artist', 'album', 'day', 'month', 'hour', 'device'].includes(
            args.group_by,
          )
        )
          throw invalid('Unsupported legacy telemetry grouping.');
        return {
          ...telemetryStats(filter, args.group_by as Parameters<typeof telemetryStats>[1]),
          telemetry: call.services.telemetry.status(connectionId),
        };
      }
      if (!['none', 'track', 'artist', 'album', 'day', 'month', 'hour'].includes(args.group_by))
        throw invalid('This grouping requires view analytics or legacy telemetry.');
      const fresh = args.refresh ? await refreshHistory(call) : {};
      const coverage = historyCoverage(connectionId);
      const window = historyWindow(filter);
      if (args.group_by !== 'none')
        return {
          items: rankPlays(filter, args.group_by as Parameters<typeof rankPlays>[1]).map(
            ({ lastPlayed, ...row }) => ({
              ...row,
              last_played: iso(lastPlayed as number),
            }),
          ),
          coverage,
          window,
          ...(args.group_by === 'artist' ? { artist_credit: args.artist_credit } : {}),
          ...(args.group_by === 'track' ? { track_grouping: args.track_grouping } : {}),
          ...(['day', 'month', 'hour'].includes(args.group_by) ? { time_zone: zone } : {}),
          ...fresh,
        };
      const { total, items } = listPlays(filter);
      return {
        ...providerPage({ total, items }, args, ({ playedAt, album: _, artists: __, ...play }) => ({
          ...play,
          played_at: iso(playedAt),
        })),
        coverage,
        window,
        ...fresh,
      };
    },
  }),
  defineTool({
    name: 'get_top_items',
    title: 'Top tracks and artists',
    description:
      'The favourites as Spotify calculates them: short is about 4 weeks, medium 6 months, long a year.',
    input: {
      type: z.enum(['tracks', 'artists']).default('tracks'),
      range: z.enum(['short', 'medium', 'long']).default('medium'),
      limit: limit(20, 50),
      offset: z.number().int().min(0).max(99).default(0),
    },
    run: async (args, { connection }) => {
      const catalog = connection.catalog;
      const read = args.type === 'tracks' ? catalog?.getTopTracks : catalog?.getTopArtists;
      if (!read) throw unsupported(connection, 'catalog');
      const page = await read.call(catalog, {
        time_range: `${args.range}_term`,
        limit: args.limit,
        offset: args.offset,
      });
      return providerPage(page, args, args.type === 'tracks' ? (x) => rawTrackView(x) : artistView);
    },
  }),
  defineTool({
    name: 'get_taste_profile',
    title: 'Taste profile',
    description:
      'What JamRelay knows about the taste of the user: favourite artists with scores, which data it rests on, and stated preferences. Pass explain to see why given tracks score as they do.',
    input: {
      artists: limit(20, 100).describe('Favourite artists to list'),
      explain: z.array(z.string()).max(50).optional().describe('Track URIs to score'),
      refresh: z.boolean().default(false).describe('Read everything again first; slow'),
    },
    run: async (args, { connection, services }) => {
      const { connectionId } = connection.summary;
      const report = args.refresh
        ? await services.taste.sync(connection, { force: true })
        : undefined;
      const failed = Object.entries(report ?? {}).filter(([, x]) => x.status === 'failed');
      const taste = services.playlists.taste(connection);
      const tracks = args.explain?.length
        ? await services.playlists.loadTracks(connection, { type: 'tracks', ids: args.explain })
        : undefined;
      return {
        favourite_artists: taste
          .favouriteArtists(args.artists)
          .map(({ followed, ...artist }) => ({ ...artist, ...(followed ? { followed } : {}) })),
        based_on: taste.coverage(),
        history: historyCoverage(connectionId),
        preferences: listPreferences(connectionId).length,
        ...(tracks
          ? { explained: tracks.map((track) => ({ ...trackView(track), ...taste.explain(track) })) }
          : {}),
        ...(failed.length ? { not_refreshed: Object.fromEntries(failed) } : {}),
        ...(args.refresh ? { sync: syncStatus(connectionId) } : {}),
      };
    },
  }),
  defineTool({
    name: 'manage_preferences',
    title: 'Preferences',
    description:
      'Store what the user said they like, dislike or never want to hear (exclude), for tracks, artists or albums. Affects every ranking, playlist build and smart_next. Kept in JamRelay only.',
    input: {
      action: z.enum(['list', 'set', 'remove']),
      uris: z.array(z.string()).min(1).max(50).optional().describe('set, remove'),
      preference: z.enum(['like', 'dislike', 'exclude']).optional().describe('set'),
      note: z.string().max(300).optional().describe('set: the reason in the words of the user'),
    },
    run: async (args, { connection }) => {
      const { connectionId } = connection.summary;
      const { action, uris, preference, note } = args;
      if (action === 'list') {
        if (uris || preference || note) throw invalid('list takes no other parameters.');
        return {
          items: listPreferences(connectionId).map(({ createdAt, ...item }) => ({
            ...item,
            since: iso(createdAt)!.slice(0, 10),
          })),
        };
      }
      if (!uris) throw invalid(`${action} needs uris.`);
      const refs = uris.map((uri) => normalizeEntity(connection, uri));
      const bad = refs.find((ref) => !['track', 'artist', 'album'].includes(ref.type));
      if (bad) throw invalid(`Preferences cover tracks, artists and albums, not ${bad.type}.`);
      if (action === 'remove') {
        if (preference || note) throw invalid('remove takes only uris.');
        const removed = refs.filter((ref) => removePreference(connectionId, ref.type, ref.id));
        return { ok: true, removed: removed.length };
      }
      if (!preference) throw invalid('set needs preference.');
      const catalog = connection.catalog!;
      const read = {
        track: async (id: string) => await catalog.getTrack(id),
        artist: async (id: string) => await catalog.getArtist?.(id),
        album: async (id: string) => (await catalog.getAlbums?.([id]))?.[0],
      };
      const found = [];
      for (const ref of refs) {
        const type = ref.type as 'track' | 'artist' | 'album';
        const item: any = await read[type](ref.id);
        if (!item) throw new ApiError(404, 'ITEM_NOT_FOUND', `${ref.uri} was not found.`);
        found.push({ type, id: ref.id, name: String(item.name), preference, note });
      }
      for (const item of found) setPreference(connectionId, item);
      return { ok: true, preference, items: found.map((item) => item.name) };
    },
  }),
  defineTool({
    name: 'smart_next',
    title: 'Suggest the next track',
    description:
      'One track that fits what is playing now, with the reason. Uses the current session, taste, history and which artists the user combines in own playlists; skips what was played recently or is queued. Changes nothing: play it with add_to_queue.',
    input: {
      from: SOURCE_SCHEMA.optional().describe('Pick from this instead of everything known'),
      alternatives: z.number().int().min(0).max(10).default(0),
      avoid_played_days: z.number().min(0).max(365).default(1),
    },
    run: async (args, call) => {
      const { connection, services } = call;
      const { connectionId } = connection.summary;
      const fresh = await refreshHistory(call);
      const state: any = await connection.playback!.getPlaybackState();
      const queue = state?.item
        ? ((await connection.playback!.getQueue?.().catch(() => undefined))?.items ?? [])
        : [];
      const session: PlaylistTrack[] = listPlays({
        connectionId,
        since: Date.now() - 4 * 3_600_000,
        limit: 50,
      }).items.map((play) =>
        toPlaylistTrack({
          uri: play.uri,
          id: play.uri.split(':').at(-1),
          name: play.title,
          artists: play.artists.map((name) => ({ name })),
          album: { name: play.album ?? '' },
        }),
      );
      const taste = services.playlists.taste(connection);
      const current =
        state?.item && state.item.type !== 'episode'
          ? toPlaylistTrack(state.item)
          : (session[0] ?? null);
      let pool = args.from
        ? await services.playlists.loadTracks(connection, args.from, taste)
        : knownTracks(connectionId);
      if (!pool.length && !args.from)
        pool = await services.playlists.loadTracks(connection, { type: 'top_tracks' }, taste);
      const { ranked, skipped_recent } = rankNext(pool, {
        taste,
        current,
        taken: [...session, ...queue.filter(Boolean).map((item) => toPlaylistTrack(item))],
        neighbours: current ? artistNeighbours(connectionId, current.artist) : new Map(),
        avoidPlayedSince: Date.now() - args.avoid_played_days * DAY,
      });
      const view = (x: (typeof ranked)[number]) => ({
        ...trackView(x.track),
        score: x.score,
        reasons: x.reasons,
      });
      if (!ranked[0])
        throw new ApiError(
          404,
          'NO_SUGGESTION',
          pool.length
            ? 'Everything in the selection was played recently or is excluded. Lower avoid_played_days or give another source.'
            : 'No tracks are known yet. Give a source, or run get_taste_profile with refresh.',
        );
      return {
        next: view(ranked[0]),
        ...(args.alternatives
          ? { alternatives: ranked.slice(1, 1 + args.alternatives).map(view) }
          : {}),
        after: current ? trackView(current) : null,
        considered: ranked.length,
        ...(skipped_recent ? { skipped_recent } : {}),
        ...fresh,
      };
    },
  }),
];
