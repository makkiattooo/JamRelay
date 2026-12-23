import type { TasteProfile } from '../taste/profile.js';
import { spacingViolations } from './arrange.js';
import { totalMs } from './normalize.js';
import { dedupe } from './operations.js';
import type { PlaylistTrack } from './types.js';

export const brief = (track: PlaylistTrack) => ({
  uri: track.uri,
  title: track.title,
  artist: track.artists.map((artist) => artist.name).join(', '),
});
export const minutes = (tracks: PlaylistTrack[]) => Math.round(totalMs(tracks) / 6000) / 10;

/** Length of the longest increasing run of positions: the entries that did not have to move. */
function longestIncreasing(values: number[]) {
  const tails: number[] = [];
  for (const value of values) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (tails[middle]! < value) low = middle + 1;
      else high = middle;
    }
    tails[low] = value;
  }
  return tails.length;
}

/** Compares entry by entry, so duplicates count separately. */
export function compareTracks(before: PlaylistTrack[], after: PlaylistTrack[]) {
  const positions = new Map<string, number[]>();
  before.forEach((track, index) =>
    positions.set(track.key, [...(positions.get(track.key) ?? []), index]),
  );
  const added: PlaylistTrack[] = [];
  const order: number[] = [];
  for (const track of after) {
    const index = positions.get(track.key)?.shift();
    if (index === undefined) added.push(track);
    else order.push(index);
  }
  const left = new Set([...positions.values()].flat());
  return {
    added,
    removed: before.filter((_, index) => left.has(index)),
    moved: order.length - longestIncreasing(order),
    unchanged: order.length,
  };
}

const top = (tracks: PlaylistTrack[], name: (track: PlaylistTrack) => string, limit: number) => {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    const value = name(track);
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value, tracksCount]) => ({ name: value, tracks: tracksCount }));
};

export type AnalysisSection = 'duplicates' | 'spacing' | 'taste' | 'versions';

export function analyzePlaylist(
  tracks: PlaylistTrack[],
  sections: AnalysisSection[],
  context: { taste: TasteProfile; artistGap: number; limit: number },
) {
  const playable = tracks.filter((track) => track.writable);
  const artists = new Set(playable.map((track) => track.artistKey));
  const leading = top(playable, (track) => track.artist, 10);
  const years = playable.flatMap((track) =>
    track.releaseDate ? [Number(track.releaseDate.slice(0, 4))] : [],
  );
  const exact = dedupe(playable, 'exact').duplicates;
  const semantic = dedupe(playable, 'recording').duplicates;
  const spacing = spacingViolations(tracks, { artistGap: context.artistGap }).artist;
  const count = (groups: typeof exact) => groups.reduce((sum, x) => sum + x.removed.length, 0);
  const result: Record<string, unknown> = {
    tracks: tracks.length,
    minutes: minutes(tracks),
    artists: artists.size,
    top_artists: leading.slice(0, 5),
    largest_artist_share: playable.length
      ? Math.round(((leading[0]?.tracks ?? 0) / playable.length) * 100) / 100
      : 0,
    explicit: playable.filter((track) => track.explicit).length,
    release_years: years.length ? { from: Math.min(...years), to: Math.max(...years) } : null,
    // Entries the Web API cannot add back: local files, episodes, tracks no longer available.
    not_rewritable: tracks.length - playable.length,
    exact_duplicates: count(exact),
    same_recording_duplicates: count(semantic),
    artist_repeats_too_close: spacing.length,
  };
  if (sections.includes('duplicates'))
    result.duplicates = semantic.slice(0, context.limit).map((group) => ({
      keep: brief(group.kept),
      others: group.removed.map((track) => ({ ...brief(track), position: track.position })),
    }));
  if (sections.includes('spacing'))
    result.spacing = {
      artist_gap: context.artistGap,
      positions: spacing.slice(0, context.limit),
    };
  if (sections.includes('versions'))
    result.versions = top(
      playable.flatMap((track) => track.kinds.map((kind) => ({ ...track, title: kind }))),
      (x) => x.title,
      20,
    ).map(({ name, tracks: n }) => ({ version: name, tracks: n }));
  if (sections.includes('taste')) {
    const scored = playable
      .map((track) => ({ track, ...context.taste.explain(track) }))
      .sort((a, b) => b.score - a.score);
    const of = (kind: string) => scored.filter((x) => x.familiarity === kind).length;
    const view = (x: (typeof scored)[number]) => ({
      ...brief(x.track),
      score: x.score,
      reasons: x.reasons,
    });
    const size = Math.min(5, Math.floor(scored.length / 2));
    result.taste = {
      average_score: scored.length
        ? Math.round((scored.reduce((sum, x) => sum + x.score, 0) / scored.length) * 100) / 100
        : null,
      familiar: of('familiar'),
      known_artist: of('known_artist'),
      new: of('new'),
      best: scored.slice(0, size).map(view),
      weakest: scored
        .slice(scored.length - size)
        .reverse()
        .map(view),
      based_on: context.taste.coverage(),
    };
  }
  return result;
}
