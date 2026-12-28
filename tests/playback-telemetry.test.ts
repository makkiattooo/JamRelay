import { describe, expect, it, vi } from 'vitest';
import { getDatabase } from '../src/db/database.js';
import { PlaybackTelemetry } from '../src/telemetry/playback.js';
import { telemetryStats } from '../src/telemetry/stats.js';
import { harness } from './fixtures/harness.js';
import type { ProviderConnection } from '../src/providers/types.js';

const base = Date.parse('2026-03-29T00:59:58Z');
const state = (
  id: string,
  progress: number,
  playing = true,
  device = 'device-a',
  duration = 180_000,
) => ({
  item: {
    id,
    name: 'Track ' + id,
    artists: [
      { id: 'a', name: 'Artist' },
      { id: 'b', name: 'Guest' },
    ],
    album: { id: 'album', name: 'Album' },
    metadata: { durationMs: duration, providerUri: 'spotify:track:' + id },
  },
  progressMs: progress,
  isPlaying: playing,
  device: { id: device, type: 'Computer' },
});
const filter = { connectionId: 'spotify-default', until: base + 1_000_000 };
const create = async () => {
  const h = await harness();
  const telemetry = new PlaybackTelemetry(h.spotify.registry, { intervalSeconds: 5 });
  const observe = (seconds: number, raw: unknown) =>
    telemetry.observe(h.registry(), raw, base + seconds * 1000);
  return { ...h, telemetry, observe };
};
describe('playback telemetry', () => {
  it('counts advancing playback, excludes paused time and classifies an early transition only as probable', async () => {
    const h = await create();
    h.observe(0, state('1', 0));
    h.observe(5, state('1', 5000));
    h.observe(10, state('1', 10000));
    h.observe(15, state('1', 10000, false));
    h.observe(25, state('1', 10000, false));
    h.observe(30, state('1', 10000));
    h.observe(35, state('1', 15000));
    h.observe(40, state('2', 1000));
    const data = await h.call('get_listening_history', {
      view: 'telemetry',
      group_by: 'track',
      since: new Date(base).toISOString(),
      until: new Date(base + 45000).toISOString(),
    });
    expect(data.window).toMatchObject({
      listened_ms: 15000,
      sessions_started: 2,
      pauses: 1,
      resumes: 1,
      probable_skips: 1,
      likely_completions: 0,
    });
    expect(data.items[0]).toMatchObject({ name: 'Track 1', listened_ms: 15000, probable_skips: 1 });
    expect(data.skip_classification).toBe('probable_not_confirmed');
    // Telemetry does not generate provider plays or make network requests to read statistics.
    expect((await h.call('get_listening_history', { refresh: false })).coverage.plays).toBe(0);
    expect(h.spotify.requests).toEqual([]);
  });
  it('does not count seeks or inference across a long observation gap', async () => {
    const h = await create();
    h.observe(0, state('1', 0));
    h.observe(5, state('1', 5000));
    h.observe(10, state('1', 60000));
    h.observe(15, state('1', 1000));
    h.observe(60, state('1', 46000));
    h.observe(65, state('1', 51000));
    expect(telemetryStats(filter, 'track').window).toMatchObject({
      listened_ms: 10000,
      seeks_forward: 1,
      seeks_backward: 1,
      monitoring_gaps: 1,
      probable_skips: 0,
      sessions_started: 2,
    });
  });
  it('separates devices, likely completions and same-track repeat', async () => {
    const h = await create();
    h.observe(0, state('1', 175000));
    h.observe(5, state('2', 0));
    h.observe(10, state('2', 5000));
    h.observe(15, state('3', 1000, true, 'device-b'));
    h.observe(20, state('3', 176000, true, 'device-b'));
    h.observe(25, state('3', 1000, true, 'device-b'));
    const stats = telemetryStats(filter, 'device');
    expect(stats.items).toHaveLength(2);
    expect(stats.window).toMatchObject({
      device_changes: 1,
      likely_completions: 1,
      repeats: 1,
      probable_skips: 0,
    });
    expect(stats.items[0].id).not.toContain('device-a');
    expect(JSON.stringify(stats)).not.toContain('device-a');
  });
  it('keeps unknown device transitions unknown rather than inventing skips', async () => {
    const h = await create();
    h.observe(0, { ...state('1', 8000), device: { type: 'Computer' } });
    h.observe(5, { ...state('2', 1000), device: { type: 'Computer' } });
    expect(telemetryStats(filter, 'track').window).toMatchObject({
      unknown_transitions: 1,
      probable_skips: 0,
    });
  });
  it('cuts listened time to a requested range, splits DST buckets, and credits collaborators independently', async () => {
    const h = await create();
    h.observe(0, state('1', 0));
    h.observe(5, state('1', 5000));
    const period = { ...filter, since: base + 1000, until: base + 4000, timeZone: 'Europe/Warsaw' };
    expect(
      telemetryStats(period, 'hour').items.map(({ name, listened_ms }) => [name, listened_ms]),
    ).toEqual([
      ['01', 1000],
      ['03', 2000],
    ]);
    const artists = telemetryStats(period, 'artist');
    expect(artists.window.listened_ms).toBe(3000);
    expect(artists.items.map(({ name, listened_ms }) => [name, listened_ms])).toEqual([
      ['Artist', 3000],
      ['Guest', 3000],
    ]);
    expect(telemetryStats({ ...period, artistCredit: 'primary' }, 'artist').items).toHaveLength(1);
  });
  it('isolates accounts', async () => {
    const h = await create();
    const other = {
      ...h.registry(),
      summary: { ...h.registry().summary, connectionId: 'other' },
    } as ProviderConnection;
    h.observe(0, state('1', 0));
    h.observe(5, state('1', 5000));
    h.telemetry.observe(other, state('2', 0), base);
    h.telemetry.observe(other, state('2', 5000), base + 5000);
    expect(telemetryStats(filter, 'track').items).toEqual([
      expect.objectContaining({ name: 'Track 1', listened_ms: 5000 }),
    ]);
    expect(telemetryStats({ ...filter, connectionId: 'other' }, 'track').items).toEqual([
      expect.objectContaining({ name: 'Track 2', listened_ms: 5000 }),
    ]);
  });
  it('closes abandoned sessions at their last observed instant on restart', async () => {
    const h = await create();
    h.observe(0, state('1', 0));
    h.observe(5, state('1', 5000));
    const next = new PlaybackTelemetry(h.spotify.registry, { intervalSeconds: 5 });
    try {
      next.start();
      const session = getDatabase()
        .prepare('SELECT ended_at,end_reason,listened_ms FROM playback_sessions')
        .get();
      expect(session).toEqual({
        ended_at: base + 5000,
        end_reason: 'interrupted',
        listened_ms: 5000,
      });
    } finally {
      await next.stop();
    }
  });
  it('polls the real provider adapter read-only and respects rate limits', async () => {
    const h = await harness();
    vi.useFakeTimers();
    const monitor = new PlaybackTelemetry(h.spotify.registry, { intervalSeconds: 5 });
    try {
      const set = (position: number) => {
        h.spotify.player.state = {
          is_playing: true,
          progress_ms: position,
          item: {
            id: '1',
            name: 'Track 1',
            uri: 'spotify:track:1',
            artists: [{ id: 'a', name: 'artist' }],
            duration_ms: 180000,
          },
          device: { id: 'a', type: 'Computer' },
        };
      };
      set(0);
      monitor.start();
      await vi.advanceTimersByTimeAsync(1000);
      set(5000);
      await vi.advanceTimersByTimeAsync(5000);
      expect(
        telemetryStats({ connectionId: 'spotify-default', until: Date.now() + 1 }, 'track').window
          .listened_ms,
      ).toBe(5000);
      h.spotify.faults.request = () =>
        Object.assign(new Error('rate limit'), { status: 429, retryAfter: 120 });
      await vi.advanceTimersByTimeAsync(5000);
      expect(monitor.status('spotify-default')).toMatchObject({
        state: 'backoff',
        error: 'HTTP 429',
      });
      const calls = h.spotify.requests.length;
      await vi.advanceTimersByTimeAsync(60000);
      expect(h.spotify.requests.length).toBe(calls);
      expect(h.spotify.writes).toEqual([]);
      expect(h.spotify.player.commands).toEqual([]);
    } finally {
      await monitor.stop();
      vi.useRealTimers();
    }
  });
});
