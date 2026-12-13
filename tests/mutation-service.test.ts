import { describe, expect, it, vi } from 'vitest';
import { PlaylistMutationService, type MutationState } from '../src/playlists/mutation-service.js';

const state = (uris: string[]): MutationState => ({
  raw: uris.map((uri) => ({ uri })),
  tracks: uris.map((uri) => ({ uri })),
});

describe('PlaylistMutationService', () => {
  const lock = { lockKey: 'playlist' };

  it('reads fresh, snapshots, writes, verifies and records in order', async () => {
    const events: string[] = [];
    let current = state(['old']);
    const service = new PlaylistMutationService({
      read: async () => {
        events.push('read');
        return current;
      },
      write: async (uris) => {
        events.push('write');
        current = state(uris);
      },
      snapshot: (_value, reason) => {
        events.push(`snapshot:${reason}`);
        return { id: reason };
      },
      invalidate: () => events.push('invalidate'),
      record: ({ status }) => events.push(`record:${status}`),
    });

    const result = await service.execute('replace', state(['old']), ['new'], lock);
    expect(result.verification.ok).toBe(true);
    expect(events).toEqual([
      'invalidate',
      'read',
      'snapshot:REPLACE',
      'write',
      'invalidate',
      'read',
      'snapshot:replace_after',
      'record:completed',
    ]);
  });

  it('writes the original back and verifies it when verification fails', async () => {
    let current = state(['old']);
    let writes = 0;
    const record = vi.fn();
    const service = new PlaylistMutationService({
      read: async () => current,
      write: async (uris) => {
        current = state(++writes === 1 ? ['unexpected'] : uris);
      },
      snapshot: (_value, reason) => ({ id: reason }),
      record,
    });

    const result = await service.execute('replace', state(['old']), ['new'], lock);
    expect(result.partialFailure?.rollbackSucceeded).toBe(true);
    expect(current).toEqual(state(['old']));
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'partial_failure', rollbackSucceeded: true }),
    );
  });

  it.each([
    ['playlist_state_stale', state(['changed']), ['new'], {}],
    ['playlist_contains_unsupported_items', { raw: [{}, {}], tracks: [{ uri: 'old' }] }, ['a'], {}],
    ['playlist_would_be_emptied', state(['old']), [], {}],
  ])('refuses with %s before writing', async (code, current, desired, options) => {
    const write = vi.fn(async () => undefined);
    const service = new PlaylistMutationService({
      read: async () => current as MutationState,
      write,
      snapshot: (_value, reason) => ({ id: reason }),
      record: vi.fn(),
    });
    await expect(
      service.execute('replace', state(['old']), desired as string[], { ...lock, ...options }),
    ).rejects.toThrow(code as string);
    expect(write).not.toHaveBeenCalled();
  });
});
