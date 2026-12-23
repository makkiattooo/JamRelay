import { randomInt } from 'node:crypto';
import { listTrackDetails } from '../db/state.js';
import type { PlaylistGateway } from '../providers/playlist-gateway.js';
import type { ProviderRegistry } from '../providers/registry.js';
import type { ProviderConnection } from '../providers/types.js';
import { TasteProfile } from '../taste/profile.js';
import { mapLimit } from '../utils/concurrency.js';
import { brief, compareTracks, minutes } from './analysis.js';
import { buildTracks, resolveBuild, type BuildInput } from './builder.js';
import { toPlaylistTrack } from './normalize.js';
import {
  applyOperations,
  operationSources,
  type Constraint,
  type Operation,
  type Step,
} from './operations.js';
import {
  claimPlan,
  finishPlan,
  loadPlan,
  PlanError,
  savePlan,
  setPlanPlaylist,
  type NewPlaylist,
  type StoredPlan,
} from './plans.js';
import { latestOperation, loadSnapshot } from './snapshots.js';
import { loadSource, loadSources, type Source } from './sources.js';
import type { PlaylistTrack } from './types.js';
import { planWrite } from './write-plan.js';
import {
  PlaylistWriteError,
  PlaylistWriter,
  type PlaylistContent,
  type PlaylistTarget,
} from './writer.js';

const SAMPLE = 10;
export type Preview = {
  plan_id: string;
  status: 'ready' | 'blocked' | 'no_changes';
  playlist_id?: string;
  creates?: string;
  before?: { tracks: number; minutes: number };
  after: { tracks: number; minutes: number };
  changes: {
    added: number;
    removed: number;
    moved: number;
    added_sample?: unknown[];
    removed_sample?: unknown[];
  };
  steps?: Step[];
  constraints?: Constraint[];
  selection?: unknown;
  first_tracks?: unknown[];
  seed?: number;
  write?: { mode: string; requests: number; dates_lost?: number };
  warnings?: string[];
};

/** Entries the provider accepts back. Versions saved by JamRelay 2.0 hold plain URIs. */
const isReaddable = (uri: string) =>
  Boolean(uri) && !uri.startsWith('fixed:') && !/^spotify:(?!track:)/.test(uri);

/** Everything that changes playlists: select, preview as a stored plan, apply exactly that plan. */
export class PlaylistService {
  readonly writer: PlaylistWriter;
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly gateway: PlaylistGateway,
    writer?: PlaylistWriter,
  ) {
    this.writer = writer ?? new PlaylistWriter(gateway);
  }

  target(connection: ProviderConnection): PlaylistTarget {
    return {
      provider: connection.summary.provider,
      connection_id: connection.summary.connectionId,
    };
  }

  taste(connection: ProviderConnection) {
    return TasteProfile.load(connection.summary.connectionId);
  }

  private sourceContext(connection: ProviderConnection, taste: TasteProfile, seed: number) {
    const target = this.target(connection);
    return {
      connection,
      taste,
      seed,
      warnings: [] as string[],
      readPlaylist: async (id: string) => (await this.writer.read(id, target)).tracks,
    };
  }

  loadTracks(
    connection: ProviderConnection,
    source: Source,
    taste = this.taste(connection),
    seed = 0,
  ) {
    return loadSource(source, this.sourceContext(connection, taste, seed));
  }

  private preview(
    kind: string,
    connection: ProviderConnection,
    before: PlaylistContent | null,
    after: PlaylistTrack[],
    details: {
      playlistId?: string;
      create?: NewPlaylist;
      allowEmpty?: boolean;
      blocked?: boolean;
      seed?: number;
      extra?: Partial<Preview>;
      warnings?: string[];
    },
  ): Preview {
    const target = this.target(connection);
    const old = before?.tracks ?? [];
    const diff = compareTracks(old, after);
    const beforeKeys = old.map((track) => track.key);
    const afterKeys = after.map((track) => track.key);
    const write = planWrite(beforeKeys, afterKeys, this.writer.positional(target));
    if (!details.create && write.mode === 'none')
      return {
        plan_id: '',
        status: 'no_changes',
        playlist_id: details.playlistId,
        after: { tracks: after.length, minutes: minutes(after) },
        changes: { added: 0, removed: 0, moved: 0 },
        ...details.extra,
      };
    const warnings = [...(details.warnings ?? [])];
    if (write.datesLost)
      warnings.push(`${write.datesLost} kept tracks will show a new "date added".`);
    const summary = {
      ...(details.playlistId ? { playlist_id: details.playlistId } : {}),
      ...(details.create ? { creates: details.create.name } : {}),
      ...(before ? { before: { tracks: old.length, minutes: minutes(old) } } : {}),
      after: { tracks: after.length, minutes: minutes(after) },
      changes: {
        added: diff.added.length,
        removed: diff.removed.length,
        moved: diff.moved,
        ...(diff.added.length && !details.create
          ? { added_sample: diff.added.slice(0, SAMPLE).map(brief) }
          : {}),
        ...(diff.removed.length
          ? { removed_sample: diff.removed.slice(0, SAMPLE).map(brief) }
          : {}),
      },
      ...details.extra,
      ...(details.create || diff.moved ? { first_tracks: after.slice(0, SAMPLE).map(brief) } : {}),
      ...(details.seed === undefined ? {} : { seed: details.seed }),
      write: { mode: write.mode, requests: write.requests },
      ...(warnings.length ? { warnings } : {}),
    };
    const id = savePlan({
      kind,
      target,
      playlistId: details.playlistId ?? null,
      before: beforeKeys,
      after: afterKeys,
      summary,
      create: details.create,
      allowEmpty: details.allowEmpty,
      blocked: details.blocked,
      revision: before?.revision,
    });
    return { plan_id: id, status: details.blocked ? 'blocked' : 'ready', ...summary };
  }

  async previewEdit(
    connection: ProviderConnection,
    playlistId: string,
    operations: Operation[],
    options: { seed?: number; allowEmpty?: boolean; copyTo?: NewPlaylist } = {},
  ): Promise<Preview> {
    const seed = options.seed ?? randomInt(1_000_000);
    const taste = this.taste(connection);
    const before = await this.writer.read(playlistId, this.target(connection), { fresh: true });
    const context = this.sourceContext(connection, taste, seed);
    const sources = await loadSources(operationSources(operations), context);
    const result = applyOperations(before.tracks, operations, { taste, sources, seed });
    if (!result.tracks.length && before.tracks.length && !options.allowEmpty)
      throw new PlaylistWriteError('playlist_would_be_emptied');
    const usesSeed = operations.some(
      (x) =>
        x.op === 'shuffle' || x.op === 'refresh' || ('from' in x && typeof x.from === 'object'),
    );
    const extra = {
      steps: result.steps,
      constraints: result.constraints,
      ...(context.warnings.length ? { warnings: context.warnings } : {}),
    };
    if (options.copyTo)
      return this.preview(
        'edit_copy',
        connection,
        null,
        result.tracks.filter((track) => track.writable),
        {
          create: options.copyTo,
          blocked: result.blocked,
          extra,
          ...(usesSeed ? { seed } : {}),
        },
      );
    return this.preview('edit', connection, before, result.tracks, {
      playlistId,
      allowEmpty: options.allowEmpty,
      blocked: result.blocked,
      extra,
      ...(usesSeed ? { seed } : {}),
    });
  }

  async selectTracks(connection: ProviderConnection, input: BuildInput) {
    const build = resolveBuild(input);
    const seed = build.seed ?? randomInt(1_000_000);
    const taste = this.taste(connection);
    const context = this.sourceContext(connection, taste, seed);
    const sources = await loadSources(build.sources, context);
    const excluded = (
      await mapLimit(build.exclude_playlists ?? [], { concurrency: 2 }, (id) =>
        loadSource({ type: 'playlist', ids: [id] }, context),
      )
    ).flat();
    return {
      ...buildTracks(build, { taste, sources, excluded, seed }),
      build,
      seed,
      taste,
      warnings: context.warnings,
    };
  }

  async previewBuild(
    connection: ProviderConnection,
    input: BuildInput,
    destination: { create?: NewPlaylist; playlistId?: string; mode: 'replace' | 'append' },
  ): Promise<Preview> {
    const {
      tracks,
      constraints,
      selection,
      seed,
      taste,
      warnings: limits,
    } = await this.selectTracks(connection, input);
    if (!tracks.length)
      throw new PlanError('PLAN_BLOCKED', 'No track matches. Relax the filters or add sources.');
    const coverage = taste.coverage();
    const warnings =
      input.rank !== 'source' && !coverage.top_items && !coverage.saved_tracks && !coverage.history
        ? ['Nothing is known about your taste yet, so the ranking follows the source order.']
        : [];
    warnings.push(...limits);
    return this.previewTracks(connection, 'build', tracks, destination, {
      seed,
      extra: { constraints, selection },
      warnings,
    });
  }

  /** Plans writing chosen tracks to a new playlist, or over or after the content of an existing one. */
  async previewTracks(
    connection: ProviderConnection,
    kind: string,
    tracks: PlaylistTrack[],
    destination: { create?: NewPlaylist; playlistId?: string; mode: 'replace' | 'append' },
    details: { seed?: number; extra?: Partial<Preview>; warnings?: string[] } = {},
  ): Promise<Preview> {
    if (destination.create)
      return this.preview(kind, connection, null, tracks, {
        ...details,
        create: destination.create,
      });
    const before = await this.writer.read(destination.playlistId!, this.target(connection), {
      fresh: true,
    });
    const known = new Set(before.tracks.map((track) => track.recordingKey));
    const after =
      destination.mode === 'append'
        ? [...before.tracks, ...tracks.filter((track) => !known.has(track.recordingKey))]
        : tracks;
    return this.preview(kind === 'build' ? 'rebuild' : kind, connection, before, after, {
      ...details,
      playlistId: destination.playlistId,
    });
  }

  /** Plans one new playlist per part. Parts are dealt by length, keeping artists spread out. */
  async previewSplit(
    connection: ProviderConnection,
    playlistId: string,
    names: string[],
    by: 'balanced' | 'order',
    isPublic: boolean,
  ) {
    const content = await this.writer.read(playlistId, this.target(connection), { fresh: true });
    const tracks = content.tracks.filter((track) => track.writable);
    if (tracks.length < names.length)
      throw new PlanError('PLAN_BLOCKED', 'The playlist has fewer tracks than requested parts.');
    const parts = names.map(() => [] as PlaylistTrack[]);
    if (by === 'order') {
      const size = Math.ceil(tracks.length / names.length);
      tracks.forEach((track, index) => parts[Math.floor(index / size)]!.push(track));
    } else {
      const load = names.map(() => ({ ms: 0, artists: new Map<string, number>() }));
      for (const track of [...tracks].sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))) {
        const ms = track.durationMs ?? 0;
        let best = 0;
        for (let i = 1; i < load.length; i++) {
          const count = (at: number) => load[at]!.artists.get(track.artistKey) ?? 0;
          if (count(i) < count(best) || (count(i) === count(best) && load[i]!.ms < load[best]!.ms))
            best = i;
        }
        load[best]!.ms += ms;
        load[best]!.artists.set(
          track.artistKey,
          (load[best]!.artists.get(track.artistKey) ?? 0) + 1,
        );
        parts[best]!.push(track);
      }
      for (const part of parts) part.sort((a, b) => a.position! - b.position!);
    }
    return parts.flatMap((part, index) =>
      part.length
        ? [
            this.preview('split', connection, null, part, {
              create: { name: names[index]!, public: isPublic },
            }),
          ]
        : [],
    );
  }

  /** Reads a saved version with whatever titles are known locally. */
  version(id: string, connection: ProviderConnection, playlistId?: string) {
    const saved = loadSnapshot(id);
    if (
      saved.connectionId !== connection.summary.connectionId ||
      (playlistId && saved.providerPlaylistId !== playlistId)
    )
      throw Object.assign(new Error('version_target_mismatch'), {
        code: 'version_target_mismatch',
      });
    const known = listTrackDetails(saved.uris);
    const tracks = saved.uris.map((uri, position) => {
      const details = known.get(uri);
      const track = toPlaylistTrack(
        {
          uri,
          id: uri.split(':').at(-1),
          name: details?.title ?? '',
          artists: details ? details.artist.split(', ').map((name) => ({ name })) : [],
          album: { name: details?.album ?? '' },
          duration_ms: details?.durationMs,
        },
        position,
      );
      return isReaddable(uri)
        ? track
        : { ...track, writable: false, key: `fixed:${uri.replace(/^fixed:/, '')}` };
    });
    return { ...saved, tracks };
  }

  async previewRestore(
    connection: ProviderConnection,
    playlistId: string,
    versionId?: string,
  ): Promise<Preview & { restores: string }> {
    const { provider, connection_id } = this.target(connection);
    const warnings: string[] = [];
    const before = await this.writer.read(playlistId, { provider, connection_id }, { fresh: true });
    let id = versionId;
    if (!id) {
      const last = latestOperation(playlistId, connection_id, provider);
      if (!last) throw new Error('no_reversible_operation');
      id = last.before_snapshot_id as string;
      const left = last.after_snapshot_id ? loadSnapshot(last.after_snapshot_id).uris : [];
      if (left.join() !== before.tracks.map((track) => track.uri ?? track.key).join())
        warnings.push(
          'The playlist was changed after the last JamRelay change. Undoing it discards those later changes too.',
        );
    }
    const version = this.version(id, connection, playlistId);
    // Entries that cannot be re-added can only come back if they are still in the playlist.
    const present = new Map<string, number>();
    for (const track of before.tracks)
      if (!track.writable) present.set(track.key, (present.get(track.key) ?? 0) + 1);
    const after = version.tracks.filter((track) => {
      if (track.writable) return true;
      const left = present.get(track.key) ?? 0;
      present.set(track.key, left - 1);
      return left > 0;
    });
    const lost = version.tracks.length - after.length;
    if (lost)
      warnings.push(`${lost} local files or episodes of that version cannot be added back.`);
    const kept = before.tracks.filter(
      (track) => !track.writable && (present.get(track.key) ?? 0) > 0,
    );
    if (kept.length)
      warnings.push(`${kept.length} local files or episodes added since then stay at the end.`);
    const names = new Map(before.tracks.map((track) => [track.key, track]));
    const preview = this.preview(
      'restore',
      connection,
      before,
      [...after, ...kept].map((track) => names.get(track.key) ?? track),
      { playlistId, allowEmpty: true, warnings },
    );
    return { ...preview, restores: id };
  }

  /** Writes exactly the previewed order, or refuses when the playlist is no longer the same. */
  async apply(
    planId: string,
    options: { resume?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    const plan = loadPlan(planId);
    if (plan.status === 'applied') return { ...plan.result, already_applied: true };
    if (plan.status === 'blocked')
      throw new PlanError(
        'PLAN_BLOCKED',
        'A strict constraint cannot be met. Relax it and preview again.',
      );
    if (plan.status === 'interrupted' && !options.resume)
      throw new PlanError(
        'PLAN_NOT_READY',
        'The server stopped while this plan was written. Use manage_operation with action resume to finish it.',
      );
    if (plan.status === 'ready' && plan.expiresAt < Date.now())
      throw new PlanError('PLAN_EXPIRED', 'The preview is older than 24 hours. Create a new one.');
    if (!claimPlan(planId, options.resume ? ['interrupted'] : ['ready'], 'applying'))
      throw new PlanError('PLAN_NOT_READY', `The plan is ${loadPlan(planId).status}.`);
    try {
      const result = await this.write(plan, options.resume ?? false);
      finishPlan(planId, result.ok ? 'applied' : 'failed', result, result.playlist_id as string);
      return result;
    } catch (error) {
      const stale = error instanceof PlaylistWriteError && error.code === 'playlist_state_stale';
      const reason = error instanceof Error ? error.message : String(error);
      finishPlan(planId, 'failed', { ok: false, error: stale ? 'PLAYLIST_CHANGED' : reason });
      if (stale)
        throw new PlanError(
          'PLAYLIST_CHANGED',
          'The playlist changed after the preview. Nothing was written; preview again.',
        );
      throw error;
    }
  }

  private async write(plan: StoredPlan, resume: boolean): Promise<Record<string, unknown>> {
    let playlistId = plan.playlistId;
    let url: unknown;
    if (plan.create && !playlistId) {
      const created: any = await this.gateway.create(
        {
          name: plan.create.name,
          description: plan.create.description ?? '',
          public: plan.create.public,
        },
        plan.target,
      );
      playlistId = String(created.id);
      url = created.metadata?.providerUrl;
      setPlanPlaylist(plan.id, playlistId);
    }
    const outcome = await this.writer.update(
      plan.kind,
      playlistId!,
      plan.target,
      // After an interruption the playlist is somewhere between both states, by our own doing.
      () => plan.after,
      {
        ...(plan.create || resume ? {} : { expected: plan.before }),
        allowEmpty: plan.allowEmpty,
      },
    );
    return {
      ok: outcome.ok,
      plan_id: plan.id,
      playlist_id: playlistId,
      ...(url ? { url } : {}),
      operation_id: outcome.operation_id,
      tracks: outcome.tracks,
      write_mode: outcome.mode,
      verified: outcome.ok,
      undo_version_id: outcome.version_before,
      ...(outcome.failure ? { failure: outcome.failure } : {}),
    };
  }

  connection(target: PlaylistTarget) {
    const connection = this.registry.getConnection(target.connection_id);
    if (!connection) throw new Error('CONNECTION_UNAVAILABLE');
    return connection;
  }
}
