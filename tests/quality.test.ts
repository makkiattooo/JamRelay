import { describe, it, expect } from 'vitest';
import { normalizeText } from '../src/music/normalize.js';
import { chunks } from '../src/utils/chunks.js';
import { normalizeSpotifyError, SpotifyApiError } from '../src/spotify/errors.js';
describe('normalising, chunks and errors', () => {
  it('normalizes unicode punctuation and ignores feature suffix for title matching', () =>
    expect(normalizeText('Beyoncé — Halo (feat. Jay-Z)')).toBe('beyonce halo'));
  it('normalizes all supported feature suffix forms to the base title', () => {
    for (const value of [
      'Song feat. Artist',
      'Song ft. Artist',
      'Song featuring Artist',
      'Song (feat. Artist)',
      'Song (ft. Artist)',
    ])
      expect(normalizeText(value)).toBe('song');
  });
  for (const n of [99, 100, 101, 200, 201])
    it('chunks ' + n, () =>
      expect(chunks(Array.from({ length: n }), 100).length).toBe(Math.ceil(n / 100)),
    );
  it('normalizes Spotify API errors', () => {
    const e = normalizeSpotifyError(429, { error: { message: 'slow' } }, 3);
    expect(e).toBeInstanceOf(SpotifyApiError);
    expect(e.code).toBe('rate_limited');
    expect(e.retryAfter).toBe(3);
  });
  it('keeps library writes at current 40 item chunks', () =>
    expect(chunks(Array.from({ length: 81 }), 40).map((x) => x.length)).toEqual([40, 40, 1]));
});
