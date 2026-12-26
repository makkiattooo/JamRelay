import { afterEach, describe, expect, it, vi } from 'vitest';
import { song } from './fixtures/fake-spotify.js';
import { harness } from './fixtures/harness.js';

const slow = song('Slow', 'Ann', { isrc: 'PLAAA0000001' });
const fast = song('Fast', 'Bob', { isrc: 'PLAAA0000002' });
const lost = song('Lost', 'Cyd', { isrc: 'PLAAA0000003' });
const features = (isrc: string, tempo: number) => ({
  id: 'x',
  href: 'https://open.spotify.com/track/x',
  isrc,
  tempo,
  key: 2,
  mode: 1,
  energy: 0.5,
  danceability: 0.5,
  valence: 0.5,
  acousticness: 0,
  instrumentalness: 0,
  loudness: -8,
});

/** Stands in for ReccoBeats and LRCLIB; records what was asked. */
function sources() {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    asked.push(url.host);
    if (url.host === 'lrclib.net')
      return url.searchParams.get('track_name') === 'Lost'
        ? new Response('{}', { status: 404 })
        : Response.json({ plainLyrics: 'la\u202e la', syncedLyrics: '[00:01.00] la' });
    return Response.json({
      content: [features('PLAAA0000001', 62), features('PLAAA0000002', 124)],
    });
  });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const asked = sources();
  const h = await harness();
  const id = h.playlist([slow, fast, lost]);
  return { asked, h, id };
}

describe('enrichment', () => {
  it('finds tracks by tempo, counting half tempo, and asks only once', async () => {
    const { asked, h, id } = await setup();
    const args = { playlist_id: id, bpm_min: 120, bpm_max: 130 };
    const found = await h.call('search_by_tempo', args);
    expect(found).toMatchObject({ checked: 3, unknown: 1, matched: 2 });
    expect(found.items[0]).toMatchObject({ title: 'Slow', bpm: 62, key: 'D major' });
    const exact = await h.call('search_by_tempo', { ...args, exact_tempo: true });
    expect(exact.matched).toBe(1);
    // Once by ISRC and once by Spotify ID for the unknown one; the second search asks nothing.
    expect(asked).toEqual(['api.reccobeats.com', 'api.reccobeats.com']);
  });
  it('looks up by ISRC and says what is unknown', async () => {
    const { h } = await setup();
    const { items } = await h.call('get_audio_features', {
      tracks: ['PLAAA0000002', 'PLAAA0000009'],
    });
    expect(items[0]).toMatchObject({ bpm: 124, key: 'D major' });
    expect(items[1]).toEqual({ isrc: 'PLAAA0000009', unknown: true });
  });
  it('returns cleaned lyrics, plain or synced, and remembers misses', async () => {
    const { asked, h } = await setup();
    const query = { artist: 'Ann', title: 'Slow' };
    expect((await h.call('get_lyrics', query)).lyrics).toBe('la la');
    expect((await h.call('get_lyrics', { ...query, synced: true })).lyrics).toBe('[00:01.00] la');
    for (let i = 0; i < 2; i++)
      expect(await h.call('get_lyrics', { artist: 'Cyd', title: 'Lost' })).toMatchObject({
        found: false,
      });
    expect(asked).toHaveLength(2);
    expect((await h.call('get_lyrics', { artist: 'Ann' })).error.code).toBe('INVALID_ARGUMENT');
  });
  it('filters by mode and stops a lyrics check that is told to slow down', async () => {
    const { h, id } = await setup();
    const args = { playlist_id: id, bpm_min: 60, bpm_max: 130, mode: 'minor' };
    expect(await h.call('search_by_tempo', args)).toMatchObject({ matched: 0 });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string) =>
      input.includes('lrclib') ? new Response('', { status: 429 }) : real(input),
    );
    const result = await h.call('enrich_playlist', { playlist_id: id, check_lyrics: true });
    expect(result.lyrics).toMatchObject({ checked: 0, stopped: expect.any(String) });
  });
  it('sums up a playlist', async () => {
    const { h, id } = await setup();
    const result = await h.call('enrich_playlist', { playlist_id: id, check_lyrics: true });
    expect(result).toMatchObject({
      tracks: 3,
      unknown: 1,
      average: { bpm: 93 },
      keys: { 'D major': 2 },
      lyrics: { checked: 3, with_lyrics: 2 },
    });
  });
});
