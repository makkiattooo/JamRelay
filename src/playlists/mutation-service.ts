import { McpPermissionEngine } from '../mcp/permissions.js';

export type MutationState = {
  raw: unknown[];
  tracks: Array<{ uri?: string | null }>;
  [key: string]: unknown;
};

export type MutationServiceDependencies = {
  /** Must return the provider's current content, never a cached view. */
  read: () => Promise<MutationState>;
  write: (orderedUris: string[]) => Promise<void>;
  snapshot: (
    state: MutationState,
    reason: string,
  ) => {
    id: string;
    providerId?: string | null;
    connectionId?: string | null;
  };
  record: (input: {
    status: 'completed' | 'partial_failure';
    beforeSnapshotId: string;
    afterSnapshotId?: string;
    error?: string;
    rollbackAttempted?: boolean;
    rollbackSucceeded?: boolean;
    rollbackError?: string;
  }) => void;
  invalidate?: () => void;
};

export type MutationOptions = {
  /** Serializes writers of the same playlist inside this process. */
  lockKey: string;
  /** Set only when emptying the playlist is what was asked for. */
  allowEmpty?: boolean;
};

export class PlaylistMutationError extends Error {
  constructor(
    readonly code:
      'playlist_state_stale' | 'playlist_contains_unsupported_items' | 'playlist_would_be_emptied',
  ) {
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

const identities = (state: MutationState) =>
  state.tracks.flatMap((track) => (track.uri ? [track.uri] : []));
const same = (left: string[], right: string[]) =>
  left.length === right.length && left.every((value, index) => value === right[index]);

/**
 * The only path that rewrites an existing playlist: fresh read, lossless check,
 * staleness check, snapshot, write, verified read, and a rollback that is only
 * reported as successful once the provider shows the original content again.
 */
export class PlaylistMutationService {
  constructor(private readonly dependencies: MutationServiceDependencies) {}

  execute(
    operation: string,
    planned: MutationState,
    orderedUris: string[],
    options: MutationOptions,
  ) {
    return withLock(options.lockKey, () => this.run(operation, planned, orderedUris, options));
  }

  private async fresh() {
    this.dependencies.invalidate?.();
    return this.dependencies.read();
  }

  private async run(
    operation: string,
    planned: MutationState,
    orderedUris: string[],
    options: MutationOptions,
  ) {
    const before = await this.fresh();
    const original = identities(before);
    // Anything without an identity (local files, unavailable entries, episodes)
    // could not be written back, so a rewrite would silently delete it.
    if (original.length !== before.raw.length)
      throw new PlaylistMutationError('playlist_contains_unsupported_items');
    if (!same(original, identities(planned)))
      throw new PlaylistMutationError('playlist_state_stale');
    const expected = orderedUris.filter(Boolean);
    if (!expected.length && original.length && !options.allowEmpty)
      throw new PlaylistMutationError('playlist_would_be_emptied');

    // Appending keeps every existing entry in place; anything else is destructive.
    if (!original.every((uri, index) => expected[index] === uri))
      await McpPermissionEngine.enforceDestructive();

    const safety = this.dependencies.snapshot(before, operation.toUpperCase());
    try {
      await this.dependencies.write(expected);
      const after = await this.fresh();
      if (after.raw.length !== expected.length || !same(identities(after), expected))
        throw new Error('playlist_integrity_mismatch');
      const afterSnapshot = this.dependencies.snapshot(after, operation + '_after');
      this.dependencies.record({
        status: 'completed',
        beforeSnapshotId: safety.id,
        afterSnapshotId: afterSnapshot.id,
      });
      return {
        safetySnapshotId: safety.id,
        afterSnapshotId: afterSnapshot.id,
        after,
        verification: { ok: true, count: expected.length },
      };
    } catch (error) {
      let rollbackSucceeded = false;
      let rollbackError: string | undefined;
      try {
        await this.dependencies.write(original);
        rollbackSucceeded = same(identities(await this.fresh()), original);
        if (!rollbackSucceeded) rollbackError = 'rollback_verification_failed';
      } catch (rollbackFailure) {
        rollbackError = String(rollbackFailure);
      }
      this.dependencies.record({
        status: 'partial_failure',
        beforeSnapshotId: safety.id,
        error: String(error),
        rollbackAttempted: true,
        rollbackSucceeded,
        rollbackError,
      });
      return {
        safetySnapshotId: safety.id,
        afterSnapshotId: undefined,
        verification: { ok: false, count: 0 },
        partialFailure: {
          completed: false,
          error: String(error),
          rollbackAttempted: true,
          rollbackSucceeded,
          rollbackError,
          ...(rollbackSucceeded
            ? {}
            : {
                recovery: `Run restore_playlist_snapshot with snapshot_id ${safety.id} to recover the original content.`,
              }),
        },
      };
    }
  }
}
