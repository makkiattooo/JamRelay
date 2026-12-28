import { describe, expect, it } from 'vitest';
import { importSpotifyHistory } from '../src/analytics/import.js';
import { listeningReport } from '../src/analytics/report.js';
import { recordPlays } from '../src/taste/history.js';
import { getDatabase } from '../src/db/database.js';
import { harness } from './fixtures/harness.js';

const account = 'spotify-default',
  start = Date.parse('2026-03-29T00:50:00Z'),
  target = { provider: 'spotify', connectionId: account };
const row = (id: string, offset: number, ms = 120000) => ({
  ts: new Date(start + offset).toISOString(),
  spotify_track_uri: 'spotify:track:' + id,
  ms_played: ms,
  master_metadata_track_name: 'Song ' + id,
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  platform: 'android',
  ip_addr: 'PRIVATE_IP',
  username: 'PRIVATE_USER',
});
const play = (id: string, at: number) => ({
  playedAt: at,
  track: {
    id,
    name: 'Song ' + id,
    artists: [
      { id: 'artist', name: 'Artist' },
      { id: 'guest', name: 'Guest' },
    ],
    album: { id: 'album', name: 'Album', release_date: '1999' },
    metadata: { durationMs: 180000, providerUri: 'spotify:track:' + id },
  },
});
describe('local listening analytics', () => {
  it('imports idempotently and never persists raw personal data', async () => {
    await harness();
    const records = [
      row('a', 0),
      row('b', 10000),
      row('a', 0),
      { spotify_episode_uri: 'spotify:episode:test' },
    ];
    expect(importSpotifyHistory(account, records, true, true)).toMatchObject({
      added: 2,
      duplicates: 1,
      non_music: 1,
      dry_run: true,
      coverage_registered: false,
    });
    expect(importSpotifyHistory(account, records, false, true)).toMatchObject({
      added: 2,
      duplicates: 1,
      non_music: 1,
      coverage_registered: true,
    });
    expect(importSpotifyHistory(account, records, false, true)).toMatchObject({
      added: 0,
      duplicates: 3,
    });
    expect(
      JSON.stringify(getDatabase().prepare('SELECT * FROM imported_playback').all()),
    ).not.toMatch(/PRIVATE_/);
    expect(listeningReport({ connectionId: account, source: 'imported' }).summary).toMatchObject({
      plays: 2,
      listened_ms: 240000,
      unique_tracks: 2,
    });
  });
  it('keeps API records and exact import time separate, with explicit overlap policy', async () => {
    const h = await harness();
    recordPlays(target, [play('a', start), play('b', start + 10000), play('c', start + 20000)]);
    importSpotifyHistory(account, [row('a', 0, 30000), row('b', 10000, 5000)]);
    expect(listeningReport({ connectionId: account }).summary).toMatchObject({
      plays: 3,
      measured_plays: 0,
      listened_ms: null,
    });
    importSpotifyHistory(account, [row('a', 0, 30000), row('b', 10000, 5000)], false, true);
    const result = await h.call('get_listening_history', { view: 'analytics', group_by: 'track' });
    expect(result.summary).toMatchObject({
      plays: 3,
      api_records: 1,
      imported_records: 2,
      listened_ms: 35000,
      estimated_plays: 1,
      estimated_listened_ms: 180000,
      total_listened_ms: 215000,
      unknown_time_plays: 0,
      nominal_duration_ms: 540000,
    });
    expect(result.coverage.api_records_suppressed_in_window).toBe(2);
    expect(h.spotify.requests).toEqual([]);
    expect(listeningReport({ connectionId: account, source: 'history' }).summary.plays).toBe(3);
  });
  it('ranks API estimates by time, preserves unknowns and replaces estimates with imports', async () => {
    await harness();
    recordPlays(target, [play('a', start), play('b', start + 10000), play('c', start + 20000)]);
    getDatabase()
      .prepare("UPDATE listening_events SET duration_ms=NULL WHERE provider_track_id='c'")
      .run();
    const opts = { connectionId: account, sort: 'time' as const };
    const before = listeningReport(opts);
    expect(before.summary).toMatchObject({
      listened_ms: null,
      estimated_plays: 2,
      estimated_listened_ms: 360000,
      total_listened_ms: 360000,
      unknown_time_plays: 1,
    });
    expect(before.items.find((r) => r.name === 'Song c')).toMatchObject({
      estimated_listened_ms: null,
      total_listened_ms: null,
      unknown_time_plays: 1,
    });
    importSpotifyHistory(account, [row('a', 0, 0)], false, true);
    const after = listeningReport(opts);
    expect(after.summary).toMatchObject({
      plays: 3,
      measured_plays: 1,
      listened_ms: 0,
      estimated_plays: 1,
      estimated_listened_ms: 180000,
      total_listened_ms: 180000,
      unknown_time_plays: 1,
    });
    expect(after.items[0]).toMatchObject({ name: 'Song b', total_listened_ms: 180000 });
    expect(after.activity.monthly[0]).toMatchObject({
      total_listened_ms: 180000,
      unknown_time_plays: 1,
    });
    expect(listeningReport({ ...opts, source: 'imported' }).summary).toMatchObject({
      measured_plays: 1,
      listened_ms: 0,
      estimated_listened_ms: null,
      total_listened_ms: 0,
    });
  });
  it('rejects invalid rows without claiming coverage; isolates accounts', async () => {
    await harness();
    expect(
      importSpotifyHistory(
        account,
        [row('a', 0), { ...row('b', 1000), ms_played: -1 }],
        false,
        true,
      ),
    ).toMatchObject({ added: 1, rejected: 1, coverage_registered: false });
    expect(() => importSpotifyHistory('other', [row('x', 0)])).toThrow('INVALID_IMPORT_ACCOUNT');
    expect(listeningReport({ connectionId: 'other', source: 'imported' }).summary.plays).toBe(0);
  });
  it('resolves old featured artist names without rewriting history or double-counting credits', async () => {
    await harness();
    recordPlays(target, [
      play('known', start),
      play('legacy', start + 1000),
      play('duplicate-credit', start + 2000),
    ]);
    const update = getDatabase().prepare(
      'UPDATE listening_events SET evidence_json=? WHERE provider_track_id=?',
    );
    update.run(JSON.stringify({ artists: ['Artist', 'Guest'] }), 'legacy');
    update.run(
      JSON.stringify({
        artistCredits: [
          { id: 'artist', name: 'Artist' },
          { id: 'guest', name: 'Guest' },
          { name: ' guest ' },
        ],
      }),
      'duplicate-credit',
    );
    const options = { connectionId: account, since: start + 1000, group: 'artist' as const };
    const before = getDatabase().prepare('SELECT * FROM listening_events ORDER BY id').all();
    const report = listeningReport(options);
    expect(report.summary).toMatchObject({ plays: 2, unique_artists: 2 });
    expect(report.items).toHaveLength(2);
    expect(report.items.find((r) => r.id === 'id:guest')).toMatchObject({
      plays: 2,
      estimated_listened_ms: 360000,
    });
    expect(listeningReport({ ...options, group: 'artist_pair' }).items).toMatchObject([
      { plays: 2 },
    ]);
    expect(listeningReport({ ...options, artistCredit: 'primary' }).items).toMatchObject([
      { id: 'id:artist', plays: 2 },
    ]);
    expect(getDatabase().prepare('SELECT * FROM listening_events ORDER BY id').all()).toEqual(
      before,
    );
  });
  it('does not merge ambiguous names or resolve identities using other accounts', async () => {
    await harness();
    const unknown = play('legacy', start + 1000);
    unknown.track.artists = [
      { id: 'artist', name: 'Artist' },
      { id: '', name: 'Guest' },
    ];
    recordPlays(target, [unknown]);
    recordPlays({ ...target, connectionId: 'other' }, [play('other', start)]);
    const options = { connectionId: account, group: 'artist' as const };
    expect(listeningReport(options).items.some((r) => r.id === 'name:guest')).toBe(true);
    const second = play('second', start + 2000);
    second.track.artists[1]!.id = 'different-guest';
    recordPlays(target, [play('known', start), second]);
    const guests = listeningReport(options).items.filter((r) => r.name === 'Guest');
    expect(guests.map((r) => r.id).sort()).toEqual([
      'id:different-guest',
      'id:guest',
      'name:guest',
    ]);
  });
  it('handles local DST, collaborators, release decades and time windows', async () => {
    await harness();
    recordPlays(target, [
      play('a', start),
      play('a', start + 1000 * 60 * 20),
      play('b', start + 1000 * 60 * 21),
    ]);
    const f = { connectionId: account, timeZone: 'Europe/Warsaw', since: start + 1000 * 60 * 10 };
    const report = listeningReport({ ...f, group: 'artist_pair' });
    expect(report.summary).toMatchObject({
      plays: 2,
      unique_tracks: 2,
      newly_observed_tracks: 1,
      active_days: 1,
    });
    expect(report.activity.hours[3]).toBe(2);
    expect(report.items[0]).toMatchObject({ name: 'Artist & Guest', plays: 2 });
    const decade = listeningReport({ ...f, group: 'decade' });
    expect(decade.items[0]).toMatchObject({ name: '1990s', plays: 2 });
  });
});

it('CLI previews, imports and reports from private temporary files', async () => {
  const { directory } = await harness();
  const { writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { closeDatabase } = await import('../src/db/database.js');
  const { runOperator } = await import('../src/operator.js');
  const { vi } = await import('vitest');
  const file = join(directory, 'history with spaces.json');
  await writeFile(file, JSON.stringify([row('a', 0)]));
  closeDatabase();
  vi.stubEnv('JAMRELAY_DATA_DIR', directory);
  vi.stubEnv('JAMRELAY_DB_PATH', join(directory, 'jamrelay.db'));
  try {
    let output = '';
    const call = async (args: string[]) => {
      const code = await runOperator([...args, '--json'], (x) => (output = x));
      return { code, body: JSON.parse(output) };
    };
    expect(await call(['history', 'import', account, file, '--dry-run'])).toMatchObject({
      code: 0,
      body: { dry_run: true, added: 1 },
    });
    expect(await call(['history', 'import', account, file])).toMatchObject({
      code: 1,
      body: { error: 'CONFIRMATION_REQUIRED' },
    });
    expect(
      await call(['history', 'import', account, file, '--authoritative', '--yes']),
    ).toMatchObject({ code: 0, body: { coverage_registered: true } });
    expect(
      await call(['history', 'analytics', account, 'track', '0', 'UTC', 'combined', 'time']),
    ).toMatchObject({ code: 0, body: { summary: { plays: 1, listened_ms: 120000 } } });
  } finally {
    vi.unstubAllEnvs();
  }
});
