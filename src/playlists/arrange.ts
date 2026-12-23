import type { PlaylistTrack } from './types.js';

/** Small seeded generator: the same seed always gives the same order. */
export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(values: readonly T[], seed: number): T[] {
  const next = random(seed);
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export type Spacing = { artistGap?: number; albumGap?: number };

/** Positions whose artist or album also occurs within the previous `gap` tracks. */
export function spacingViolations(tracks: PlaylistTrack[], spacing: Spacing) {
  const find = (key: (track: PlaylistTrack) => string, gap: number) => {
    const last = new Map<string, number>();
    const positions: number[] = [];
    tracks.forEach((track, index) => {
      const value = key(track);
      if (!value) return;
      const previous = last.get(value);
      if (previous !== undefined && index - previous <= gap) positions.push(index);
      last.set(value, index);
    });
    return positions;
  };
  return {
    artist: spacing.artistGap ? find((x) => x.artistKey, spacing.artistGap) : [],
    album: spacing.albumGap ? find((x) => x.albumKey, spacing.albumGap) : [],
  };
}

/**
 * Keeps the given order as far as the gaps allow: each place takes the earliest remaining
 * track that fits. An artist that would otherwise run out of room is taken in time.
 */
export function spaceOut(
  tracks: PlaylistTrack[],
  spacing: Spacing & { keepFirst?: number; keepLast?: number },
): PlaylistTrack[] {
  const artistGap = spacing.artistGap ?? 0;
  const albumGap = spacing.albumGap ?? 0;
  const keepFirst = Math.min(spacing.keepFirst ?? 0, tracks.length);
  const keepLast = Math.min(spacing.keepLast ?? 0, tracks.length - keepFirst);
  const out = tracks.slice(0, keepFirst);
  const tail = tracks.slice(tracks.length - keepLast);
  const pool = tracks.slice(keepFirst, tracks.length - keepLast);
  const left = new Map<string, number>();
  for (const track of pool) left.set(track.artistKey, (left.get(track.artistKey) ?? 0) + 1);

  const clash = (track: PlaylistTrack, key: 'artistKey' | 'albumKey', gap: number) => {
    if (!gap || !track[key]) return false;
    for (let i = Math.max(0, out.length - gap); i < out.length; i++)
      if (out[i]![key] === track[key]) return true;
    // The kept ending counts too once it is close enough.
    const distance = pool.length;
    for (let i = 0; i + distance <= gap && i < tail.length; i++)
      if (tail[i]![key] === track[key]) return true;
    return false;
  };
  while (pool.length) {
    let urgent: string | undefined;
    if (artistGap)
      for (const [artist, count] of left)
        if (artist && (count - 1) * (artistGap + 1) + 1 >= pool.length && count > 1)
          urgent = artist;
    const fits = (track: PlaylistTrack) => !clash(track, 'artistKey', artistGap);
    const best = (accept: (track: PlaylistTrack) => boolean) => pool.findIndex(accept);
    let index = -1;
    if (urgent !== undefined) index = best((x) => x.artistKey === urgent && fits(x));
    if (index < 0) index = best((x) => fits(x) && !clash(x, 'albumKey', albumGap));
    if (index < 0) index = best(fits);
    if (index < 0) index = 0;
    const [track] = pool.splice(index, 1);
    left.set(track!.artistKey, left.get(track!.artistKey)! - 1);
    out.push(track!);
  }
  return [...out, ...tail];
}
