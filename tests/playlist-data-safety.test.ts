import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, initializeDatabase } from '../src/db/database.js';
import { registerTools } from '../src/mcp/tools.js';
import { fakeSpotify, trackEntry, uriOf, type Entry } from './fixtures/fake-spotify.js';

let directory: string;
let sequence = 0;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'jamrelay-safety-'));
  initializeDatabase({ dataDir: directory });
});
afterEach(async () => {
  closeDatabase();
  await rm(directory, { recursive: true, force: true });
});

function setup(count: number, extra: Entry[] = []) {
  const spotify = fakeSpotify();
  const tools = new Map<string, (args: any) => Promise<any>>();
  registerTools(
    {
      registerTool: (name: string, _config: unknown, callback: any) => {
        tools.set(name, callback);
        return { disable() {} };
      },
    } as any,
    spotify.client as any,
    undefined,
    true,
    spotify.registry,
    'all',
  );
  // Unique IDs: the playlist cache is process wide.
  const playlistId = `P${++sequence}`.padEnd(22, 'z');
  spotify.set(playlistId, [...Array.from({ length: count }, (_, i) => trackEntry(i)), ...extra]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await tools.get(name)!({ playlist_id: playlistId, dry_run: false, ...args });
    return result.structuredContent ?? JSON.parse(result.content[0].text);
  };
  return { spotify, playlistId, call };
}

const sorted = (values: string[]) => [...values].sort();

const reorderTools: Array<[string, Record<string, unknown>]> = [
  [
    'smart_shuffle_playlist',
    { seed: 3, min_artist_gap: 1, preserve_first_n: 0, preserve_last_n: 0 },
  ],
  ['balance_artists', { min_artist_gap: 1, strategy: 'even' }],
  ['optimize_playlist', { min_artist_gap: 1 }],
  ['sort_by_personal_affinity', { direction: 'highest_first', min_artist_gap: 1 }],
  ['personalize_playlist', { min_artist_gap: 1, seed: 2 }],
];

describe('playlist rewrites never lose tracks', () => {
  for (const [name, args] of reorderTools)
    it.each([1, 20, 101, 250])(`${name} keeps all of %i tracks`, async (count) => {
      const { spotify, playlistId, call } = setup(count);
      const before = spotify.uris(playlistId);
      const result = await call(name, args);
      expect(result.partial_failure).toBeUndefined();
      expect(sorted(spotify.uris(playlistId))).toEqual(sorted(before));
    });

  it('handles 1000+ tracks across pages and write chunks', async () => {
    const { spotify, playlistId, call } = setup(1203);
    const before = spotify.uris(playlistId);
    await call('smart_shuffle_playlist', reorderTools[0]![1]);
    expect(sorted(spotify.uris(playlistId))).toEqual(sorted(before));
    expect(spotify.uris(playlistId)).not.toEqual(before);
  });

  it('restores the original order when a later write chunk fails, and says so truthfully', async () => {
    const { spotify, playlistId, call } = setup(250);
    const before = spotify.uris(playlistId);
    spotify.faults.write = (_method, callNumber) => callNumber === 2;
    const result = await call('smart_shuffle_playlist', reorderTools[0]![1]);
    expect(result.partial_failure.rollback_succeeded).toBe(true);
    expect(spotify.uris(playlistId)).toEqual(before);
  });

  it('reports a failed rollback and how to recover, and the snapshot restores it', async () => {
    const { spotify, playlistId, call } = setup(150);
    const before = spotify.uris(playlistId);
    spotify.faults.write = (_method, callNumber) => callNumber >= 2;
    const result = await call('smart_shuffle_playlist', reorderTools[0]![1]);
    expect(result.partial_failure.rollback_succeeded).toBe(false);
    expect(result.partial_failure.recovery).toContain(result.safety_snapshot_id);
    spotify.faults.write = undefined;
    await call('restore_playlist_snapshot', { snapshot_id: result.safety_snapshot_id });
    expect(spotify.uris(playlistId)).toEqual(before);
  });

  it.each([
    ['local file', { uri: 'spotify:local:a:b:c:1', type: 'track', local: true }],
    ['episode', { uri: 'spotify:episode:' + 'e'.repeat(22), type: 'episode' }],
  ])('refuses to rewrite a playlist holding a %s', async (_label, partial) => {
    const { spotify, playlistId, call } = setup(5, [
      { name: 'x', artist: 'y', ...(partial as any) },
    ]);
    const before = spotify.uris(playlistId);
    const result = await call('smart_shuffle_playlist', reorderTools[0]![1]);
    expect(result.error.code).toBe('PLAYLIST_CONTAINS_UNSUPPORTED_ITEMS');
    expect(spotify.writes).toEqual([]);
    expect(spotify.uris(playlistId)).toEqual(before);
  });

  it('does not delete tracks added between a preview and the execution', async () => {
    const { spotify, playlistId, call } = setup(30);
    await call('sort_by_personal_affinity', { dry_run: true });
    spotify.set(playlistId, [...Array.from({ length: 35 }, (_, i) => trackEntry(i))]);
    await call('sort_by_personal_affinity', reorderTools[3]![1]);
    expect(spotify.uris(playlistId)).toHaveLength(35);
  });
});

describe('tools that read playlist entries', () => {
  it('counts tracks in statistics', async () => {
    const { call } = setup(10);
    const stats = await call('get_playlist_stats');
    expect(stats.track_count).toBe(10);
    expect(stats.total_duration_ms).toBe(2_000_000);
  });

  it('deduplicates, keeping the first occurrence', async () => {
    const { spotify, playlistId, call } = setup(5, [trackEntry(1), trackEntry(3)]);
    const result = await call('deduplicate_playlist');
    expect(result.ok).toBe(true);
    expect(spotify.uris(playlistId)).toEqual([0, 1, 2, 3, 4].map(uriOf));
  });

  it('skips tracks that are already there', async () => {
    const { spotify, playlistId, call } = setup(10);
    await call('bulk_add_tracks', {
      tracks: [{ uri: uriOf(1) }, { uri: uriOf(50) }],
      skip_existing: true,
      strict: true,
    });
    expect(spotify.uris(playlistId)).toHaveLength(11);
  });
});
