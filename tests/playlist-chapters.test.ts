import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, getDatabase, initializeDatabase } from '../src/db/database.js';
import { analyzeChapters, PlaylistChapterEngine } from '../src/playlists/chapter-engine.js';
import { toPlaylistTrack } from '../src/playlists/normalize.js';

const rawTracks = (count = 42) =>
  Array.from({ length: count }, (_, index) => {
    const section = Math.floor(index / 7);
    return {
      type: 'track',
      id: `track-${index}`,
      uri: `spotify:track:${index}`,
      name:
        index % 7 === 0 ? ['Departure', 'Crossing', 'Night Drive'][section % 3] : `Song ${index}`,
      artists: [{ id: `artist-${section}`, name: `Artist ${section}` }],
      album: { id: `album-${section}`, name: `Album ${section}` },
      duration_ms: 210_000 + (index % 4) * 30_000,
    };
  });

let roots: string[] = [];
afterEach(async () => {
  closeDatabase();
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  roots = [];
});

describe('playlist chapter engine', () => {
  it('creates deterministic contiguous chapters without changing playlist order', () => {
    const tracks = rawTracks().map((x) => toPlaylistTrack(x));
    const options = { chapterCount: 7, minTracks: 4, maxTracks: 10, style: 'narrative' as const };
    const first = analyzeChapters(tracks, options);
    const second = analyzeChapters(tracks, options);
    expect(first).toEqual(second);
    expect(first.chapters).toHaveLength(7);
    expect(first.chapters[0].start_index).toBe(0);
    expect(first.chapters.at(-1)?.end_index).toBe(tracks.length - 1);
    expect(
      first.chapters.flatMap((chapter) =>
        Array.from({ length: chapter.track_count }, (_, i) => chapter.start_index + i),
      ),
    ).toEqual(tracks.map((_, index) => index));
    expect(first.boundaries).toHaveLength(6);
  });

  it('persists a chapter set and reports stale content after playlist change', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jamrelay-chapters-'));
    roots.push(root);
    initializeDatabase({ dataDir: root, migrationsDir: join(process.cwd(), 'db/migrations') });
    let current = rawTracks();
    const engine = new PlaylistChapterEngine(async () => ({
      tracks: current.map((x) => toPlaylistTrack(x)),
      revision: 'snapshot-1',
    }));
    const saved = await engine.chapterize('playlist-1', { chapterCount: 6 });
    expect(getDatabase().prepare('SELECT COUNT(*) AS count FROM playlist_chapters').get()).toEqual({
      count: 6,
    });
    expect((await engine.get('playlist-1'))?.stale).toBe(false);
    current = [...current, { ...rawTracks(1)[0], id: 'new-track', uri: 'spotify:track:new' }];
    expect((await engine.get('playlist-1'))?.stale).toBe(true);
    expect((await engine.get('playlist-1'))?.id).toBe(saved.id);
  });

  it('starts playback at the chapter offset and records resumable progress', async () => {
    const root = await mkdtemp(join(tmpdir(), 'jamrelay-chapters-'));
    roots.push(root);
    initializeDatabase({ dataDir: root, migrationsDir: join(process.cwd(), 'db/migrations') });
    const calls: unknown[] = [];
    const tracks = rawTracks().map((x) => toPlaylistTrack(x));
    const engine = new PlaylistChapterEngine(async () => ({ tracks, revision: 'snapshot-1' }));
    const playback = { controlPlayback: async (...args: unknown[]) => calls.push(args) } as any;
    const set = await engine.chapterize('playlist-1', { chapterCount: 6 });
    const chapter = set.chapters[2]!;
    const play = (resume: boolean) =>
      engine.play(playback, 'playlist-1', chapter.number, { deviceId: 'device-1', resume });
    expect((await play(false)).started_at_index).toBe(chapter.start_index);
    expect(calls[0]).toEqual([
      'play',
      {
        device_id: 'device-1',
        context_uri: 'spotify:playlist:playlist-1',
        offset: { position: chapter.start_index },
      },
    ]);
    // Seen two tracks later: resume returns there, a plain start does not.
    await engine.trackProgress('playlist-1', tracks[chapter.start_index + 2]!.uri!);
    expect((await play(true)).started_at_index).toBe(chapter.start_index + 2);
    expect((await play(false)).started_at_index).toBe(chapter.start_index);
  });

  it('makes chapters of the requested length and handles very long playlists', () => {
    const tracks = rawTracks(200).map((x) => toPlaylistTrack({ ...x, duration_ms: 180_000 }));
    const lengths = analyzeChapters(tracks, { targetChapterMinutes: 30, style: 'balanced' });
    expect(lengths.chapters).toHaveLength(20);
    for (const chapter of lengths.chapters) {
      expect(chapter.duration_ms).toBeGreaterThan(20 * 60_000);
      expect(chapter.duration_ms).toBeLessThan(40 * 60_000);
    }
    const counted = analyzeChapters(tracks, { chapterCount: 4, style: 'balanced' });
    for (const { track_count } of counted.chapters)
      expect(Math.abs(track_count - 50)).toBeLessThan(5);
    const long = rawTracks(5000).map((x) => toPlaylistTrack(x));
    const started = performance.now();
    expect(analyzeChapters(long).chapters.length).toBeGreaterThan(100);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
