import { normalizeText, normalizeTitle, type MusicCandidate } from '../music/normalize.js';
import { albumKinds, PACKAGING_KINDS, parseTitle, type VersionKind } from '../music/versions.js';

export type MatchQuery = {
  title: string;
  artist?: string;
  album?: string;
  year?: number;
  isrc?: string;
  durationMs?: number;
  /** Which recording is wanted. Defaults to what the title says, otherwise the original. */
  version?: VersionKind | 'original';
};
export type ScoredCandidate<T extends MusicCandidate = MusicCandidate> = T & {
  score: number;
  reasons: string[];
};
export type MatchResult<T extends MusicCandidate = MusicCandidate> = {
  status: 'matched' | 'ambiguous' | 'unmatched';
  match?: ScoredCandidate<T>;
  candidates: ScoredCandidate<T>[];
};

const MATCHED = 0.8;
const POSSIBLE = 0.55;

/** Sørensen–Dice over letter pairs: tolerant to typos, strict about different words. */
export function similarity(left: string, right: string): number {
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < left.length - 1; i++) {
    const pair = left.slice(i, i + 2);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i < right.length - 1; i++) {
    const pair = right.slice(i, i + 2);
    const available = pairs.get(pair) ?? 0;
    if (available > 0) {
      shared++;
      pairs.set(pair, available - 1);
    }
  }
  return (2 * shared) / (left.length + right.length - 2);
}

const words = (haystack: string, needle: string) => ` ${haystack} `.includes(` ${needle} `);
const performance = (kinds: VersionKind[]) => [
  ...new Set(kinds.filter((kind) => !PACKAGING_KINDS.has(kind))),
];
const candidateKinds = (candidate: MusicCandidate) =>
  performance([...parseTitle(candidate.name).kinds, ...albumKinds(candidate.album?.name ?? '')]);
const durationOf = (candidate: MusicCandidate) =>
  typeof candidate.metadata?.durationMs === 'number' ? candidate.metadata.durationMs : undefined;
const isrcOf = (candidate: MusicCandidate) =>
  typeof candidate.metadata?.isrc === 'string' ? candidate.metadata.isrc.toUpperCase() : undefined;

/** How well the artist line matches, comparing whole names and ignoring order. */
function artistScore(candidate: MusicCandidate, wanted: string) {
  const query = normalizeText(wanted);
  if (!query) return 0;
  const names = candidate.artists.map((artist) => normalizeText(artist.name)).filter(Boolean);
  return Math.max(
    0,
    similarity(names.join(' '), query),
    ...names.map((name) =>
      name === query || words(query, name) || words(name, query) ? 1 : similarity(name, query),
    ),
  );
}

export function scoreCandidate<T extends MusicCandidate>(
  candidate: T,
  query: MatchQuery,
): ScoredCandidate<T> {
  const wantedIsrc = query.isrc?.toUpperCase().replace(/-/g, '');
  if (wantedIsrc && isrcOf(candidate) === wantedIsrc)
    return { ...candidate, score: 1, reasons: ['same ISRC'] };

  const reasons: string[] = [];
  const title = similarity(normalizeTitle(candidate.name), normalizeTitle(query.title));
  const artist = query.artist ? artistScore(candidate, query.artist) : undefined;
  reasons.push(title === 1 ? 'same title' : title >= 0.7 ? 'similar title' : 'different title');
  reasons.push(
    artist === undefined
      ? 'artist not given'
      : artist === 1
        ? 'same artist'
        : artist >= 0.7
          ? 'similar artist'
          : 'different artist',
  );
  // Either one being wrong makes it another song, so they multiply instead of adding up.
  let score = title * (artist === undefined ? 0.75 : 0.25 + 0.75 * artist) * 0.92;
  if ((artist !== undefined && artist < 0.6) || title < 0.6) score = Math.min(score, 0.5);

  const has = candidateKinds(candidate);
  const wants =
    query.version === 'original'
      ? []
      : performance(query.version ? [query.version] : parseTitle(query.title).kinds);
  const missing = wants.filter((kind) => !has.includes(kind));
  const extra = has.filter((kind) => !wants.includes(kind));
  if (missing.length) {
    score -= 0.3;
    reasons.push(`not ${missing.join(', ')}`);
  }
  if (extra.length) {
    score -= 0.3;
    reasons.push(`is ${extra.join(', ')}`);
  }
  if (query.album) {
    const album = normalizeTitle(candidate.album?.name ?? '');
    if (similarity(album, normalizeTitle(query.album)) >= 0.9) {
      score += 0.08;
      reasons.push('same album');
    } else {
      score -= 0.06;
      reasons.push('other album');
    }
  }
  if (query.year && candidate.album?.release_date) {
    const same = candidate.album.release_date.startsWith(String(query.year));
    if (same) score += 0.03;
    reasons.push(same ? 'same year' : 'other year');
  }
  const duration = durationOf(candidate);
  if (query.durationMs != null && duration !== undefined) {
    const delta = Math.abs(duration - query.durationMs);
    if (delta <= 3000) {
      score += 0.05;
      reasons.push('same length');
    } else if (delta > 10_000) {
      score -= 0.15;
      reasons.push('different length');
    }
  }
  return {
    ...candidate,
    score: Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000,
    reasons,
  };
}

/**
 * The same performance released more than once, for example on a single and on the album.
 * Unknown lengths prove nothing, so they count as different.
 */
export function sameRecording(left: MusicCandidate, right: MusicCandidate): boolean {
  const isrc = isrcOf(left);
  if (isrc && isrc === isrcOf(right)) return true;
  if (normalizeTitle(left.name) !== normalizeTitle(right.name)) return false;
  if (normalizeText(left.artists[0]?.name ?? '') !== normalizeText(right.artists[0]?.name ?? ''))
    return false;
  if (candidateKinds(left).sort().join() !== candidateKinds(right).sort().join()) return false;
  const a = durationOf(left);
  const b = durationOf(right);
  return a !== undefined && b !== undefined && Math.abs(a - b) <= 3000;
}

/** Album pressings first, then singles; compilations last. */
const releaseRank = (candidate: MusicCandidate) =>
  candidate.album?.type === 'compilation' ? 2 : candidate.album?.type === 'single' ? 1 : 0;

export function matchCandidates<T extends MusicCandidate>(
  items: T[],
  query: MatchQuery,
): MatchResult<T> {
  const candidates = items
    .map((item, index) => ({ index, value: scoreCandidate(item, query) }))
    .sort(
      (a, b) =>
        b.value.score - a.value.score ||
        releaseRank(a.value) - releaseRank(b.value) ||
        (a.value.album?.release_date ?? '9').localeCompare(b.value.album?.release_date ?? '9') ||
        a.index - b.index,
    )
    .map(({ value }) => value);
  const best = candidates[0];
  if (!best || best.score < POSSIBLE) return { status: 'unmatched', candidates };
  if (best.score < MATCHED) return { status: 'ambiguous', match: best, candidates };
  const rival = candidates
    .slice(1)
    .find((other) => best.score - other.score < 0.05 && !sameRecording(best, other));
  return { status: rival ? 'ambiguous' : 'matched', match: best, candidates };
}
