import { randomUUID } from 'node:crypto';
import { toolContext } from '../mcp/context.js';
import { McpPermissionEngine } from '../mcp/permissions.js';
import { isDatabaseInitialized } from '../db/database.js';
import type { PlaylistGateway } from '../providers/playlist-gateway.js';
import { toPlaylistTracks } from './normalize.js';
import { saveOperation, saveSnapshot } from './snapshots.js';
import { invalidatePlaylistStateCache, PlaylistStateReader } from './state-reader.js';
import type { PlaylistTrack } from './types.js';
import { planWrite, type WritePlan } from './write-plan.js';

export type PlaylistTarget = { provider: string; connection_id: string };
export type PlaylistContent = {
  tracks: PlaylistTrack[];
  revision: string | null;
  playlist: any;
};
export type WriteOutcome = {
  ok: boolean;
  operation_id: string;
  mode: WritePlan['mode'];
  requests: number;
  tracks: number;
  version_before: string | null;
  version_after: string | null;
  revision: string | null;
  /** Present only when the change failed after something had been written. */
  failure?: { reason: string; restored: boolean; recovery: string };
};

export class PlaylistWriteError extends Error {
  constructor(readonly code: 'playlist_state_stale' | 'playlist_would_be_emptied') {
    super(code);
  }
}

const locks = new Map<string, Promise<unknown>>();
async function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const current = previous.then(work, work);
  const settled = current.catch(() => undefined);
  locks.set(key, settled);
  try {
    return await current;
  } finally {
    if (locks.get(key) === settled) locks.delete(key);
  }
}

const keysOf = (tracks: PlaylistTrack[]) => tracks.map((track) => track.key);
const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The only path that changes the content of an existing playlist: fresh read, conflict check,
 * saved version, write, verified read. When a write fails half way the original is written
 * back. The provider has no transactions, so listeners can briefly see the steps in between.
 */
export class PlaylistWriter {
  private readonly reader: PlaylistStateReader;
  constructor(
    private readonly gateway: PlaylistGateway,
    private readonly retryDelays = [300, 1000],
  ) {
    this.reader = new PlaylistStateReader(gateway);
  }

  async read(
    playlistId: string,
    target: PlaylistTarget,
    options: { fresh?: boolean } = {},
  ): Promise<PlaylistContent> {
    if (options.fresh) invalidatePlaylistStateCache(playlistId);
    const state = await this.reader.read(playlistId, target, options);
    return {
      tracks: toPlaylistTracks(state.items),
      revision: state.providerRevision,
      playlist: state.playlist,
    };
  }

  positional(target: PlaylistTarget) {
    return (
      this.gateway.assertSupported('add', target).summary.capabilities.playlistOperations
        ?.positional === true
    );
  }

  save(
    playlistId: string,
    target: PlaylistTarget,
    content: PlaylistContent,
    reason: string,
  ): string | null {
    if (!isDatabaseInitialized()) return null;
    return saveSnapshot({
      playlistId,
      providerId: target.provider,
      connectionId: target.connection_id,
      providerRevision: content.revision,
      metadata: { name: content.playlist?.name },
      uris: content.tracks.map((track) => track.uri ?? track.key),
      reason,
    }).id;
  }

  /** `change` receives the current content, so small edits need no separate preview. */
  update(
    operation: string,
    playlistId: string,
    target: PlaylistTarget,
    change: (tracks: PlaylistTrack[]) => string[],
    options: { expected?: string[]; allowEmpty?: boolean } = {},
  ): Promise<WriteOutcome> {
    return withLock(`${target.connection_id}:${playlistId}`, () =>
      this.run(operation, playlistId, target, change, options),
    );
  }

  private async run(
    operation: string,
    playlistId: string,
    target: PlaylistTarget,
    change: (tracks: PlaylistTrack[]) => string[],
    options: { expected?: string[]; allowEmpty?: boolean },
  ): Promise<WriteOutcome> {
    const before = await this.read(playlistId, target, { fresh: true });
    const original = keysOf(before.tracks);
    if (options.expected && !same(original, options.expected))
      throw new PlaylistWriteError('playlist_state_stale');
    const wanted = change(before.tracks);
    if (!wanted.length && original.length && !options.allowEmpty)
      throw new PlaylistWriteError('playlist_would_be_emptied');
    const plan = planWrite(original, wanted, this.positional(target));
    const base = {
      operation_id: `op_${randomUUID()}`,
      mode: plan.mode,
      requests: plan.requests,
      tracks: wanted.length,
    };
    if (plan.mode === 'none')
      return {
        ...base,
        ok: true,
        version_before: null,
        version_after: null,
        revision: before.revision,
      };
    // Appending keeps every existing entry in place; anything else is destructive.
    if (plan.mode !== 'append') await McpPermissionEngine.enforceDestructive();

    const versionBefore = this.save(playlistId, target, before, `before ${operation}`);
    const record = (status: 'completed' | 'partial_failure', after: string | null, detail = {}) => {
      if (versionBefore)
        saveOperation({
          id: base.operation_id,
          playlistId,
          operation,
          beforeSnapshotId: versionBefore,
          afterSnapshotId: after,
          plan: { mode: plan.mode, requests: plan.requests, tracks: wanted.length, ...detail },
          status,
          providerId: target.provider,
          connectionId: target.connection_id,
        });
    };
    try {
      await this.execute(playlistId, target, plan);
      const after = await this.verify(playlistId, target, wanted);
      if (!after) throw new Error('playlist_integrity_mismatch');
      const versionAfter = this.save(playlistId, target, after, `after ${operation}`);
      record('completed', versionAfter);
      return {
        ...base,
        ok: true,
        version_before: versionBefore,
        version_after: versionAfter,
        revision: after.revision,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const { restored, touched } = await this.restore(playlistId, target, original);
      record('partial_failure', null, { error: reason, restored });
      // Nothing had changed: the provider's own error says more than "partial failure".
      if (!touched) throw error;
      return {
        ...base,
        ok: false,
        version_before: versionBefore,
        version_after: null,
        revision: null,
        failure: {
          reason,
          restored,
          recovery: restored
            ? 'The original content is back in place.'
            : `Call plan_playlist_restore with version_id ${versionBefore} to put the original content back.`,
        },
      };
    }
  }

  private async execute(playlistId: string, target: PlaylistTarget, plan: WritePlan) {
    for (const step of plan.steps) {
      if (toolContext.get()?.signal.aborted) throw new Error('operation_cancelled');
      switch (step.kind) {
        case 'remove':
          await this.gateway.remove(playlistId, step.keys, {}, target);
          break;
        case 'move':
          await this.gateway.reorder(
            playlistId,
            { range_start: step.from, range_length: step.count, insert_before: step.to },
            target,
          );
          break;
        case 'insert':
          await this.gateway.add(playlistId, step.keys, { ...target, position: step.at });
          break;
        case 'append':
          await this.gateway.add(playlistId, step.keys, target);
          break;
        case 'rewrite':
          await this.gateway.replace(playlistId, step.keys, target);
          break;
      }
    }
  }

  /** Providers may serve the old content for a moment after a write. */
  private async verify(playlistId: string, target: PlaylistTarget, wanted: string[]) {
    for (const delay of [0, ...this.retryDelays]) {
      if (delay) await wait(delay);
      const content = await this.read(playlistId, target, { fresh: true });
      if (same(keysOf(content.tracks), wanted)) return content;
    }
    return null;
  }

  private async restore(playlistId: string, target: PlaylistTarget, original: string[]) {
    const context = toolContext.get();
    const work = async () => {
      const current = await this.read(playlistId, target, { fresh: true });
      const plan = planWrite(keysOf(current.tracks), original, this.positional(target));
      if (plan.mode === 'none') return { restored: true, touched: false };
      await this.execute(playlistId, target, plan);
      return { restored: Boolean(await this.verify(playlistId, target, original)), touched: true };
    };
    try {
      // The caller may have timed out or gone away; putting things back must still finish.
      return context
        ? await toolContext.run(
            {
              ...context,
              signal: new AbortController().signal,
              deadlineAt: Date.now() + 60_000,
            },
            work,
          )
        : await work();
    } catch {
      return { restored: false, touched: true };
    }
  }
}
