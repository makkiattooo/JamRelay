import { describe, expect, it } from 'vitest';
import { normalizeText, normalizeTitle } from '../src/music/normalize.js';

describe('provider-neutral music primitives', () => {
  it('normalizes text without provider-shaped identifiers or URLs', () => {
    expect(normalizeText('Beyoncé — Halo (feat. Jay-Z)')).toBe('beyonce halo');
    expect(normalizeTitle('Song (Deluxe Edition)')).toBe('song');
  });
});
