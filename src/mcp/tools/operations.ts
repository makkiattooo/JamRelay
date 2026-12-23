import * as z from 'zod/v4';
import {
  completeRecoveredJob,
  cancelJob,
  getJob,
  getJobItems,
  listJobs,
  resumeJob,
} from '../../db/jobs.js';
import { ApiError } from '../../http/errors.js';
import { addTracks, commitJob, type TrackEntry, type Unresolved } from '../../playlists/add.js';
import {
  exportPlaylist,
  parsePlaylistImport,
  type PlaylistFormat,
} from '../../playlists/import-export.js';
import { toPlaylistTrack } from '../../playlists/normalize.js';
import { claimPlan, listPlans, loadPlan } from '../../playlists/plans.js';
import { planPlaylistTransfer } from '../../playlists/transfer-planner.js';
import { getRateLimit } from '../../db/state.js';
import type { ProviderCapabilityName } from '../../providers/capabilities.js';
import { CapabilityUnavailableError } from '../../providers/errors.js';
import type { ProviderRegistry } from '../../providers/registry.js';
import { toolContext } from '../context.js';
import type { Services } from '../services.js';
import { defineTool } from '../tool-runtime.js';
import { iso, limit, offset } from '../views.js';
import { normalizeEntity, playlistId } from './identifiers.js';
import { playlist } from './playlists.js';

const invalid = (message: string) => new ApiError(400, 'INVALID_ARGUMENT', message);
const format = z.enum(['json', 'csv', 'm3u8', 'txt']);

const jobId = (id: string) => (/^(job_)?\d+$/.test(id) ? Number(id.replace('job_', '')) : null);
const jobStatus = (job: any) =>
  job.payload.phase === 'ready_to_commit' && job.commitState === 'none' && job.status === 'running'
    ? 'needs_decision'
    : job.status;

function jobView(id: number) {
  const job = getJob(id, 0, 1);
  if (!job) throw new Error('operation_not_found');
  const count = (status: string) => job.counts.find((x: any) => x.status === status)?.count ?? 0;
  const status = jobStatus(job);
  const unresolved: Unresolved[] = getJobItems(id).flatMap((row) => {
    if (row.status !== 'failed') return [];
    const { title, artist, resolution } = JSON.parse(row.payload ?? '{}');
    return [
      {
        title,
        artist,
        status: resolution?.status ?? 'failed',
        alternatives: (resolution?.candidates ?? []).slice(0, 3).map((x: any) => ({
          uri: String(x.uri ?? x.id),
          title: x.name,
          artist: (x.artists ?? []).map((artist: any) => artist.name).join(', '),
          album: x.album?.name,
          confidence: x.score,
        })),
      },
    ];
  });
  return {
    operation_id: `job_${id}`,
    kind: job.type,
    status,
    found: count('completed'),
    not_found: count('failed'),
    remaining: count('pending') + count('waiting'),
    ...(status === 'waiting' && job.runAfter ? { waiting_until: iso(job.runAfter) } : {}),
    ...(job.lastErrorCode ? { error: job.lastErrorCode } : {}),
    ...(job.result ? { result: JSON.parse(job.result) } : {}),
    ...(unresolved.length
      ? { unresolved: unresolved.slice(0, 20), unresolved_total: unresolved.length }
      : {}),
    ...(status === 'needs_decision'
      ? {
          next: 'manage_operation with action commit adds the tracks that were found, cancel drops everything.',
        }
      : {}),
  };
}

function account(
  registry: ProviderRegistry,
  id: string,
  ...capabilities: ProviderCapabilityName[]
) {
  const connection = registry.getConnection(id);
  if (!connection) throw new Error('CONNECTION_NOT_GRANTED');
  if (connection.summary.connected === false) throw new Error('MUSIC_ACCOUNT_AUTH_REQUIRED');
  for (const capability of capabilities)
    if (connection.summary.capabilities[capability] !== true)
      throw new CapabilityUnavailableError(capability, connection.summary.provider, id);
  return connection;
}

/** Plans for another account need the transfer permission, whichever tool applies them. */
function applyPlan(services: Services, id: string, options: { resume?: boolean } = {}) {
  const access = toolContext.get()?.mcpAccess;
  if (
    loadPlan(id).kind === 'transfer' &&
    access &&
    !access.permissions?.includes('transfer.execute')
  )
    throw new Error('PERMISSION_NOT_GRANTED');
  return services.playlists.apply(id, options);
}

export const OPERATION_TOOLS = [
  defineTool({
    name: 'apply_plan',
    title: 'Apply a plan',
    description:
      'Write a plan made by a plan_… tool, exactly as previewed. Refused when the playlist changed in the meantime. Verifies the result, saves a version for undo and puts the original back if writing fails. Applying the same plan twice changes nothing.',
    input: { plan_id: z.string().min(1) },
    run: ({ plan_id }, { services }) => applyPlan(services, plan_id),
  }),
  defineTool({
    name: 'plan_playlist_transfer',
    title: 'Plan a transfer between accounts',
    description:
      'Match the tracks of a playlist in another connected account or service. Reports exact, likely, unclear and missing tracks; only exact and likely ones are used. Returns a plan_id for apply_plan.',
    input: {
      playlist_id: playlist,
      from: z.string().describe('connection_id of the source'),
      to: z.string().describe('connection_id of the destination'),
      name: z.string().min(1).max(100).optional().describe('Create this playlist there'),
      public: z.boolean().optional().describe('With name'),
      to_playlist_id: z.string().optional().describe('Or change this playlist there'),
      mode: z
        .enum(['add_missing', 'mirror'])
        .optional()
        .describe('With to_playlist_id. mirror also removes what the source lacks'),
    },
    run: async (args, { services }) => {
      if (Boolean(args.name) === Boolean(args.to_playlist_id))
        throw invalid('Give either name or to_playlist_id.');
      if (args.name && args.mode) throw invalid('mode needs to_playlist_id.');
      if (args.to_playlist_id && args.public !== undefined) throw invalid('public needs name.');
      const source = account(services.registry, args.from, 'playlistRead');
      const destination = account(services.registry, args.to, 'catalog', 'playlistWrite');
      const { writer } = services.playlists;
      const from = playlistId(source, args.playlist_id);
      const { tracks } = await writer.read(from, services.playlists.target(source));
      const plan = await planPlaylistTransfer({
        sourceTracks: tracks.map((track) => ({
          id: track.id,
          uri: track.uri,
          name: track.title,
          artists: track.artists,
          album: { name: track.album },
          external_ids: { isrc: track.isrc ?? undefined },
          duration_ms: track.durationMs ?? undefined,
        })),
        sourceProvider: source.summary.provider,
        sourceConnectionId: args.from,
        sourcePlaylistId: from,
        destinationProvider: destination.summary.provider,
        destinationConnectionId: args.to,
        destinationPlaylistWriteSupported: true,
        destinationCatalogSupported: true,
        searchTracks: (query) => destination.catalog!.searchTracks(query, { limit: 10 }),
        rateLimit: (provider, scope, id) => Boolean(getRateLimit(provider, scope, id)),
      });
      const found = plan.items.filter((item) => item.destination);
      const open = plan.items.filter((item) => !item.destination);
      const matching = {
        source_tracks: plan.source_count,
        exact: plan.exact_count,
        likely: plan.high_confidence_count,
        unclear: plan.ambiguous_count,
        missing: open.length - plan.ambiguous_count,
      };
      const not_transferred = open.slice(0, 20).map((item) => ({
        title: item.source.title,
        artist: item.source.artist,
        reason: item.reason,
        ...(item.candidates?.length
          ? {
              candidates: item.candidates
                .slice(0, 3)
                .map(({ metadata: _, ...candidate }) => candidate),
            }
          : {}),
      }));
      if (!found.length) return { status: 'no_matches', matching, not_transferred };
      return {
        ...(await services.playlists.previewTracks(
          destination,
          'transfer',
          found.map(({ destination: track }) =>
            toPlaylistTrack({
              id: track!.id,
              uri: track!.uri,
              name: track!.title,
              artists: [{ name: track!.artist }],
              album: { name: '' },
              metadata: track!.metadata,
            }),
          ),
          args.name
            ? { mode: 'append', create: { name: args.name, public: args.public ?? false } }
            : {
                mode: args.mode === 'mirror' ? 'replace' : 'append',
                playlistId: playlistId(destination, args.to_playlist_id!),
              },
        )),
        matching,
        ...(not_transferred.length ? { not_transferred } : {}),
      };
    },
  }),
  defineTool({
    name: 'export_playlist',
    title: 'Export a playlist',
    description: 'A playlist as text in JSON, CSV, M3U8 or tab-separated text, to keep or move.',
    input: {
      playlist_id: playlist,
      format: format.default('json'),
      limit: limit(500, 2000),
      offset,
    },
    run: async (args, { connection, services }) => {
      const id = playlistId(connection, args.playlist_id);
      const target = services.playlists.target(connection);
      const { tracks, playlist: info } = await services.playlists.writer.read(id, target);
      const part = tracks.slice(args.offset, args.offset + args.limit);
      const next = args.offset + part.length;
      return {
        name: info?.name,
        format: args.format,
        tracks: part.length,
        total: tracks.length,
        ...(next < tracks.length ? { next_offset: next } : {}),
        content: exportPlaylist(
          {
            version: 1,
            format: 'jamrelay-playlist',
            name: info?.name,
            description: info?.description ?? undefined,
            tracks: part.map((track, index) => ({
              position: args.offset + index,
              title: track.title,
              artist: track.artists.map((artist) => artist.name).join(', '),
              album: track.album || null,
              duration_ms: track.durationMs,
              uri: track.uri,
            })),
          },
          args.format as PlaylistFormat,
        ),
      };
    },
  }),
  defineTool({
    name: 'import_playlist',
    title: 'Import a playlist',
    description:
      'Read exported text (JSON, CSV, M3U8, tab-separated) and create a playlist from it or add it to one. Lines without a usable URI are looked up by title and artist. dry_run only checks the text.',
    input: {
      content: z.string().min(1).max(1_000_000),
      format,
      name: z.string().min(1).max(100).optional().describe('New playlist; default from the text'),
      playlist_id: playlist.optional().describe('Add to this one instead'),
      strict: z.boolean().default(false).describe('Import nothing if any track is unclear'),
      dry_run: z.boolean().default(false),
    },
    run: async (args, { connection, services }) => {
      if (args.name && args.playlist_id) throw invalid('Give name or playlist_id, not both.');
      const report = parsePlaylistImport(args.content, args.format);
      const { document } = report;
      const problems = report.errors.slice(0, 20);
      if (!report.ok || !document?.tracks.length)
        return {
          ok: false,
          error: { code: 'IMPORT_INVALID', message: 'The text has no usable tracks.' },
          problems,
        };
      if (document.tracks.length > 1000) throw invalid('At most 1000 tracks per import.');
      const { provider } = connection.summary;
      const entries = document.tracks.flatMap((track): TrackEntry[] => {
        const own = track.provider_mappings?.find((x) => x.provider_id === provider);
        for (const reference of [track.uri, own?.provider_uri, own?.provider_track_id])
          if (
            reference &&
            (provider !== 'spotify' || /track[:/]|^[A-Za-z0-9]{22}$/.test(reference))
          )
            try {
              return [normalizeEntity(connection, reference, 'track').uri];
            } catch {
              // A URI of another service: fall through to the title.
            }
        return track.title && track.artist
          ? [
              {
                title: track.title,
                artist: track.artist,
                ...(track.album ? { album: track.album } : {}),
                ...(track.duration_ms ? { duration_ms: Math.round(track.duration_ms) } : {}),
              },
            ]
          : [];
      });
      const summary = {
        tracks: document.tracks.length,
        by_uri: entries.filter((entry) => typeof entry === 'string').length,
        to_look_up: entries.filter((entry) => typeof entry !== 'string').length,
        unusable: document.tracks.length - entries.length,
        ...(problems.length ? { problems } : {}),
      };
      if (args.dry_run) return { ok: true, dry_run: true, name: document.name, ...summary };
      if (!entries.length) throw invalid('No line has a usable URI or a title with an artist.');
      const result = await addTracks(services.playlists, services.resolver, connection, entries, {
        ...(args.playlist_id
          ? { playlistId: playlistId(connection, args.playlist_id) }
          : {
              create: {
                name: args.name ?? document.name ?? 'Imported playlist',
                description: document.description,
                public: false,
              },
            }),
        skipExisting: Boolean(args.playlist_id),
        strict: args.strict,
      });
      return { ...result, import: summary };
    },
  }),
  defineTool({
    name: 'chapterize_playlist',
    title: 'Divide a playlist into chapters',
    description:
      'Find natural breaks in a long playlist and store them as chapters that can be played one by one. The playlist itself does not change.',
    input: {
      playlist_id: playlist,
      chapter_minutes: z.number().min(5).max(600).optional().describe('Target length, default 60'),
      chapters: z.number().int().min(1).max(50).optional().describe('Exact number instead'),
      breaks: z
        .enum(['balanced', 'music'])
        .default('music')
        .describe('Prefer equal length, or places where artist and album change'),
    },
    run: async (args, { connection, services }) => {
      if (args.chapters && args.chapter_minutes)
        throw invalid('Give chapters or chapter_minutes, not both.');
      return services.chapters(connection).chapterize(playlistId(connection, args.playlist_id), {
        targetChapterMinutes: args.chapter_minutes,
        chapterCount: args.chapters,
        style: args.breaks === 'balanced' ? 'balanced' : 'narrative',
      });
    },
  }),
  defineTool({
    name: 'get_playlist_chapters',
    title: 'Playlist chapters',
    description: 'The stored chapters of a playlist, and whether the playlist changed since.',
    input: { playlist_id: playlist },
    run: async (args, { connection, services }) => {
      const set = await services.chapters(connection).get(playlistId(connection, args.playlist_id));
      if (!set) throw new Error('chapter_not_found');
      return set;
    },
  }),
  defineTool({
    name: 'play_playlist_chapter',
    title: 'Play a chapter',
    description:
      'Play a chapter from its start, or with resume from where it was last left. Needs Premium and an active device.',
    input: {
      playlist_id: playlist,
      chapter: z.number().int().min(1),
      resume: z.boolean().default(false),
      device_id: z.string().optional(),
    },
    run: (args, { connection, services }) =>
      services
        .chapters(connection)
        .play(connection.playback!, playlistId(connection, args.playlist_id), args.chapter, {
          deviceId: args.device_id,
          resume: args.resume,
        }),
  }),
  defineTool({
    name: 'get_operation',
    title: 'Operation status',
    description:
      'Progress and result of a plan or background job by its ID. Without an ID: the latest ones.',
    input: {
      operation_id: z.string().optional().describe('plan_… or job_…'),
      limit: limit(10, 50),
    },
    run: ({ operation_id, limit: max }) => {
      if (!operation_id)
        return {
          jobs: listJobs(0, max).map((job: any) => ({
            operation_id: `job_${job.id}`,
            kind: job.type,
            status: jobStatus(job),
            created: iso(job.createdAt),
          })),
          plans: listPlans(max),
        };
      const id = jobId(operation_id);
      if (id) return jobView(id);
      const plan = loadPlan(operation_id);
      return {
        operation_id: plan.id,
        kind: plan.kind,
        status: plan.status === 'ready' && plan.expiresAt < Date.now() ? 'expired' : plan.status,
        playlist_id: plan.playlistId,
        created: iso(plan.createdAt),
        ...(plan.result ? { result: plan.result } : { preview: plan.summary }),
      };
    },
  }),
  defineTool({
    name: 'manage_operation',
    title: 'Manage an operation',
    description:
      'resume: continue a stopped job or finish an interrupted plan. commit: add what a job found although some titles are unclear. cancel: drop a job or plan that has not been written.',
    input: {
      operation_id: z.string().min(1).describe('plan_… or job_…'),
      action: z.enum(['resume', 'commit', 'cancel']),
    },
    run: async ({ operation_id, action }, { services }) => {
      const id = jobId(operation_id);
      const refuse = (status: string) =>
        new ApiError(
          409,
          'OPERATION_NOT_READY',
          `${action} is not possible: the operation is ${status}.`,
        );
      if (!id) {
        const plan = loadPlan(operation_id);
        if (action === 'commit') throw invalid('Plans are written with apply_plan.');
        if (action === 'resume') return applyPlan(services, plan.id, { resume: true });
        if (!claimPlan(plan.id, ['ready', 'blocked'], 'cancelled')) throw refuse(plan.status);
        return { ok: true, operation_id, status: 'cancelled' };
      }
      const job = getJob(id, 0, 1);
      if (!job) throw new Error('operation_not_found');
      if (action === 'commit') return commitJob(services.playlists, id, { skipUnresolved: true });
      if (action === 'cancel') {
        if (!cancelJob(id)) throw refuse(job.status);
        return jobView(id);
      }
      // Interrupted while writing: the plan knows what was meant to be written.
      const plan = job.payload.plan_id ? loadPlan(job.payload.plan_id) : undefined;
      if (job.commitState === 'uncertain' && plan?.status === 'interrupted') {
        const result = await applyPlan(services, plan.id, { resume: true });
        if (result.ok) completeRecoveredJob(id, result);
        return result;
      }
      if (!resumeJob(id)) throw refuse(jobStatus(job));
      return jobView(id);
    },
  }),
];
