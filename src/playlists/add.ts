import * as z from 'zod/v4';
import { getRateLimit } from '../db/state.js';
import {
  createJob,
  getJob,
  getJobItems,
  isJobCancelled,
  reserveJobCommit,
  finishJobCommit,
  updateJobPayload,
} from '../db/jobs.js';
import type { ProviderConnection } from '../providers/types.js';
import { parseProviderIdentifier } from '../providers/identifiers.js';
import type { TrackResolver, Resolution } from '../spotify/resolver.js';
import { matchCandidates, type MatchQuery } from '../catalog/matching.js';
import { VERSION_KINDS } from '../music/versions.js';
import { mapLimit } from '../utils/concurrency.js';
import { savePlan, type NewPlaylist } from './plans.js';
import type { PlaylistService } from './service.js';

/** More lookups than this run in the background, where they survive restarts and rate limits. */
export const INLINE_LOOKUPS = 25;

export const TRACK_QUERY = {
  title: z.string().min(1),
  artist: z.string().min(1),
  album: z.string().optional(),
  year: z.number().int().optional(),
  isrc: z.string().optional(),
  duration_ms: z.number().int().positive().optional(),
  version: z
    .enum(['original', ...VERSION_KINDS])
    .optional()
    .describe('Wanted recording'),
};
export const TRACK_ENTRY = z
  .union([z.string().min(1), z.strictObject(TRACK_QUERY)])
  .describe('Track ID/URI, or title and artist to look up');
export type TrackEntry = z.infer<typeof TRACK_ENTRY>;
export type TrackQueryInput = Exclude<TrackEntry, string>;

export type Unresolved = {
  title: string;
  artist: string;
  status: string;
  alternatives: ReturnType<typeof alternative>[];
};
export const alternative = (candidate: any) => ({
  uri: String(candidate.uri ?? candidate.metadata?.providerUri ?? candidate.id),
  title: candidate.name,
  artist: (candidate.artists ?? []).map((artist: any) => artist.name).join(', '),
  album: candidate.album?.name,
  confidence: candidate.score,
  reasons: candidate.reasons,
});

const toQuery = ({ duration_ms, ...query }: TrackQueryInput) => ({
  ...query,
  ...(duration_ms ? { durationMs: duration_ms } : {}),
});

/** One lookup per different query. Spotify answers are remembered for next time. */
export async function resolveQueries(
  connection: ProviderConnection,
  resolver: TrackResolver,
  queries: TrackQueryInput[],
  options: { fresh?: boolean } = {},
): Promise<Resolution[]> {
  if (connection.summary.connectionId === 'spotify-default')
    return resolver.resolveMany(queries.map(toQuery), { ...options, concurrency: 6 });
  return mapLimit(queries, { concurrency: 4 }, async (query) => {
    const found = await connection.catalog!.searchTracks(`${query.title} ${query.artist}`);
    const result = matchCandidates(found, toQuery(query) as MatchQuery);
    return {
      status: result.status,
      source: 'spotify_search' as const,
      match: result.match,
      candidates: result.candidates.slice(0, 5),
      confidence: result.match?.score,
      ...(result.status === 'matched' ? { id: result.match!.id, uri: result.match!.id } : {}),
    };
  });
}

export const trackKey = (provider: string, reference: string) => {
  const { id, uri } = parseProviderIdentifier(reference, provider, 'track');
  return provider === 'spotify' ? uri : id;
};

export type AddOptions = {
  create?: NewPlaylist;
  playlistId?: string;
  position?: number;
  skipExisting: boolean;
  strict: boolean;
};

/** Puts tracks into a new or existing playlist without touching what is already there. */
export async function addTracks(
  service: PlaylistService,
  resolver: TrackResolver,
  connection: ProviderConnection,
  entries: TrackEntry[],
  options: AddOptions,
): Promise<Record<string, unknown>> {
  const { provider, connectionId } = connection.summary;
  const queries = entries.filter((entry) => typeof entry !== 'string');
  if (queries.length > INLINE_LOOKUPS || (queries.length && getRateLimit(provider, 'search'))) {
    const id = createJob(
      options.create ? 'create_playlist_from_tracks' : 'add_tracks',
      {
        provider,
        connection_id: connectionId,
        phase: 'created',
        auto_commit: true,
        strict: options.strict,
        skip_existing: options.skipExisting,
        position: options.position,
        ...(options.create ?? {}),
        playlist_id: options.playlistId,
      },
      entries.map((entry) =>
        typeof entry === 'string' ? { uri: trackKey(provider, entry) } : entry,
      ),
    );
    return {
      ok: true,
      status: 'running',
      operation_id: `job_${id}`,
      tracks: entries.length,
      next: 'Call get_operation with this operation_id for progress and the result.',
    };
  }
  const direct = entries.map((entry) =>
    typeof entry === 'string' ? trackKey(provider, entry) : null,
  );
  const found = queries.length ? await resolveQueries(connection, resolver, queries) : [];
  const unresolved: Unresolved[] = [];
  let next = 0;
  const uris = direct.flatMap((uri) => {
    if (uri) return [uri];
    const query = queries[next]!;
    const result = found[next++]!;
    if (result.status === 'matched' && result.uri) return [result.uri];
    unresolved.push({
      title: query.title,
      artist: query.artist,
      status: result.status,
      alternatives: (result.candidates ?? []).slice(0, 3).map(alternative),
    });
    return [];
  });
  const report = unresolved.length ? { unresolved } : {};
  if (unresolved.length && (options.strict || !uris.length))
    return {
      ok: false,
      error: {
        code: 'TRACKS_UNRESOLVED',
        message:
          'Nothing was changed. Pick from the alternatives and pass their URIs, or set strict=false to add the rest.',
      },
      ...report,
    };
  return { ...(await write(service, connection, uris, options)), ...report };
}

const place = (
  before: string[],
  uris: string[],
  options: Omit<AddOptions, 'strict' | 'create'>,
) => {
  const known = new Set(options.skipExisting ? before : []);
  const fresh = uris.filter((uri) => {
    if (known.has(uri)) return false;
    if (options.skipExisting) known.add(uri);
    return true;
  });
  const at = Math.min(options.position ?? before.length, before.length);
  return [...before.slice(0, at), ...fresh, ...before.slice(at)];
};

async function write(
  service: PlaylistService,
  connection: ProviderConnection,
  uris: string[],
  options: AddOptions,
  onPlan?: (planId: string) => void,
): Promise<Record<string, unknown>> {
  const target = service.target(connection);
  // Creating a playlist and background jobs go through a stored plan, which can be resumed.
  if (options.create || onPlan) {
    const before = options.playlistId
      ? (await service.writer.read(options.playlistId, target, { fresh: true })).tracks.map(
          (track) => track.key,
        )
      : [];
    const after = place(before, uris, options);
    if (!options.create && after.length === before.length)
      return { ok: true, playlist_id: options.playlistId, added: 0, already_present: uris.length };
    const id = savePlan({
      kind: options.create ? 'create' : 'add',
      target,
      playlistId: options.playlistId ?? null,
      before,
      after,
      summary: { added: after.length - before.length },
      create: options.create,
    });
    onPlan?.(id);
    return { ...(await service.apply(id)), added: after.length - before.length };
  }
  let added = 0;
  const outcome = await service.writer.update(
    'add_tracks',
    options.playlistId!,
    target,
    (tracks) => {
      const before = tracks.map((track) => track.key);
      const after = place(before, uris, options);
      added = after.length - before.length;
      return after;
    },
    { allowEmpty: true },
  );
  return {
    ok: outcome.ok,
    playlist_id: options.playlistId,
    added,
    ...(uris.length > added ? { already_present: uris.length - added } : {}),
    tracks: outcome.tracks,
    ...(outcome.version_before
      ? { operation_id: outcome.operation_id, undo_version_id: outcome.version_before }
      : {}),
    ...(outcome.failure ? { failure: outcome.failure } : {}),
  };
}

/** Writes the result of a finished lookup job, at most once. */
export async function commitJob(
  service: PlaylistService,
  id: number,
  options: { skipUnresolved?: boolean } = {},
): Promise<Record<string, unknown>> {
  const job = getJob(id, 0, 1);
  if (!job) throw new Error('operation_not_found');
  if (job.status === 'completed' && job.commitState === 'completed')
    return { ...JSON.parse(job.result ?? '{}'), already_applied: true };
  const payload = job.payload;
  if (payload.phase !== 'ready_to_commit' || job.commitState !== 'none')
    throw new Error('operation_not_ready');
  const rows = getJobItems(id);
  const uris = rows.flatMap((row) => {
    const found = row.status === 'completed' && JSON.parse(row.payload ?? '{}').resolution;
    if (!found?.uri) return [];
    if (found.connection_id && found.connection_id !== job.connectionId)
      throw new Error('operation_target_mismatch');
    return [String(found.uri)];
  });
  const missing = rows.length - uris.length;
  if (!uris.length || (missing && payload.strict !== false && !options.skipUnresolved))
    throw new Error('operation_has_unresolved_tracks');
  const connection = service.connection({
    provider: job.provider,
    connection_id: job.connectionId,
  });
  if (!reserveJobCommit(id)) throw new Error('operation_not_ready');
  const save = (extra: Record<string, unknown>) =>
    updateJobPayload(id, { ...getJob(id, 0, 1).payload, ...extra });
  try {
    if (isJobCancelled(id)) throw new Error('operation_cancelled');
    const result = await write(
      service,
      connection,
      uris,
      {
        ...(job.type === 'create_playlist_from_tracks' && !payload.playlist_id
          ? {
              create: {
                name: payload.name,
                description: payload.description,
                public: payload.public ?? false,
              },
            }
          : { playlistId: payload.playlist_id }),
        position: payload.position,
        skipExisting: Boolean(payload.skip_existing || payload.skip_duplicates),
        strict: false,
      },
      (planId) => save({ plan_id: planId }),
    );
    const report = { ...result, ...(missing ? { not_found: missing } : {}) };
    save({ phase: result.ok ? 'completed' : 'failed' });
    finishJobCommit(id, report, !result.ok);
    return report;
  } catch (error) {
    save({ phase: 'failed' });
    finishJobCommit(
      id,
      { ok: false, error: error instanceof Error ? error.message : 'failed' },
      true,
    );
    throw error;
  }
}
