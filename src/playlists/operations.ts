import * as z from 'zod/v4';
import { normalizeText } from '../music/normalize.js';
import { PACKAGING_KINDS, VERSION_KINDS } from '../music/versions.js';
import type { TasteProfile } from '../taste/profile.js';
import { shuffled, spaceOut, spacingViolations } from './arrange.js';
import { totalMs } from './normalize.js';
import { SOURCE_SCHEMA, type Source } from './sources.js';
import type { PlaylistTrack } from './types.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const share = z.number().gt(0).max(1);
const count = z.number().int().min(1).max(10_000);

export const WHERE_SCHEMA = z
  .strictObject({
    uris: z.array(z.string()).max(500).optional(),
    artists: z.array(z.string()).max(100).optional().describe('Names, IDs or URIs; any credit'),
    albums: z.array(z.string()).max(100).optional().describe('Names, IDs or URIs'),
    title_contains: z.string().optional(),
    versions: z.array(z.enum(VERSION_KINDS)).optional(),
    explicit: z.boolean().optional(),
    shorter_than_minutes: z.number().positive().optional(),
    longer_than_minutes: z.number().positive().optional(),
    released_from: z.number().int().optional().describe('Year'),
    released_to: z.number().int().optional().describe('Year'),
    added_before: day.optional(),
    added_after: day.optional(),
    played_within_days: z.number().int().min(1).optional(),
    affinity_below: z.number().min(0).max(1).optional(),
    affinity_above: z.number().min(0).max(1).optional(),
  })
  // The id makes clients receive one shared definition instead of a copy per operation.
  .meta({ id: 'Where', description: 'All given conditions must match' });
export type Where = z.infer<typeof WHERE_SCHEMA>;

const place = z.union([z.enum(['start', 'end', 'spread']), z.number().int().min(0)]);

export const OPERATION_SCHEMA = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('dedupe'),
    match: z
      .enum(['exact', 'recording', 'song'])
      .default('recording')
      .describe(
        'exact: same track. recording: same song and performance on any release. song: also live, remix etc.',
      ),
    keep: z
      .enum(['first', 'last', 'best'])
      .default('first')
      .describe('best: original album version'),
  }),
  z.strictObject({ op: z.enum(['remove', 'keep']), where: WHERE_SCHEMA }),
  z.strictObject({
    op: z.literal('limit'),
    max_per_artist: count.optional(),
    max_per_album: count.optional(),
    max_artist_share: share.optional(),
    drop: z.enum(['last', 'least_liked']).default('last'),
  }),
  z.strictObject({
    op: z.literal('sort'),
    by: z.enum([
      'affinity',
      'title',
      'artist',
      'album',
      'release_date',
      'added_at',
      'duration',
      'last_played',
      'plays',
    ]),
    direction: z.enum(['asc', 'desc']).optional(),
  }),
  z.strictObject({ op: z.literal('shuffle'), seed: z.number().int().min(0).optional() }),
  z.strictObject({
    op: z.literal('space'),
    artist_gap: z.number().int().min(0).max(50).default(1).describe('Other tracks between'),
    album_gap: z.number().int().min(0).max(50).default(0),
    keep_first: z.number().int().min(0).default(0),
    keep_last: z.number().int().min(0).default(0),
    strict: z.boolean().default(false).describe('Refuse when impossible'),
  }),
  z.strictObject({ op: z.literal('move'), where: WHERE_SCHEMA, to: place }),
  z.strictObject({
    op: z.literal('move_range'),
    from: z.number().int().min(0),
    count: count.default(1),
    to: z.number().int().min(0).describe('Final index of the first moved track'),
  }),
  z.strictObject({
    op: z.literal('add'),
    from: SOURCE_SCHEMA,
    at: place.default('end'),
    max_tracks: count.optional(),
    skip_existing: z.boolean().default(true),
  }),
  z.strictObject({ op: z.literal('set'), from: SOURCE_SCHEMA }),
  z.strictObject({
    op: z.literal('trim'),
    max_minutes: z.number().positive().optional(),
    max_tracks: count.optional(),
    drop: z.enum(['last', 'first', 'least_liked']).default('last'),
  }),
  z.strictObject({
    op: z.literal('extend'),
    to_minutes: z.number().positive().optional(),
    to_tracks: count.optional(),
    from: SOURCE_SCHEMA,
  }),
  z.strictObject({
    op: z.literal('refresh'),
    share,
    replace: z.enum(['least_liked', 'recently_played', 'oldest', 'random']).default('least_liked'),
    from: SOURCE_SCHEMA,
    seed: z.number().int().min(0).optional(),
  }),
]);
export type Operation = z.infer<typeof OPERATION_SCHEMA>;

export type EngineContext = {
  taste: TasteProfile;
  /** Tracks of every source named by an operation, loaded before the engine runs. */
  sources: Map<Source, PlaylistTrack[]>;
  /** Used when an operation gives no seed; stored with the plan so a preview can be repeated. */
  seed: number;
  now?: number;
};
export type Step = { op: string; before: number; after: number; note?: string };
export type Constraint = { rule: string; satisfied: boolean; strict: boolean; detail?: string };
export type EngineResult = {
  tracks: PlaylistTrack[];
  steps: Step[];
  constraints: Constraint[];
  /** True when a strict constraint cannot be met. Such a result must not be written. */
  blocked: boolean;
};

export class OperationError extends Error {
  readonly code = 'OPERATION_INVALID';
}

const DAY = 86_400_000;
const refId = (value: string) =>
  value.match(/(?:track|album|artist)[:/]([A-Za-z0-9]+)/)?.[1] ?? value;

/** Unknown data never matches: a track without a release date is not "before 2000". */
export function matcher(where: Where, context: Pick<EngineContext, 'taste' | 'now'>) {
  const given = Object.values(where).filter((value) => value !== undefined);
  if (!given.length) throw new OperationError('where needs at least one condition.');
  const now = context.now ?? Date.now();
  const uris = where.uris && new Set(where.uris.map(refId));
  const names = (values?: string[]) =>
    values && { ids: new Set(values.map(refId)), names: new Set(values.map(normalizeText)) };
  const artists = names(where.artists);
  const albums = names(where.albums);
  const title = where.title_contains && normalizeText(where.title_contains);
  const before = where.added_before ? Date.parse(where.added_before) : undefined;
  const after = where.added_after ? Date.parse(where.added_after) + DAY : undefined;
  return (track: PlaylistTrack): boolean => {
    const year = track.releaseDate ? Number(track.releaseDate.slice(0, 4)) : undefined;
    const minutes = track.durationMs === null ? undefined : track.durationMs / 60_000;
    if (uris && !(track.id && uris.has(track.id)) && !(track.uri && uris.has(track.uri)))
      return false;
    if (
      artists &&
      !track.artists.some(
        (a) => (a.id && artists.ids.has(a.id)) || artists.names.has(normalizeText(a.name)),
      )
    )
      return false;
    if (
      albums &&
      !(track.albumId && albums.ids.has(track.albumId)) &&
      !(track.album && albums.names.has(normalizeText(track.album)))
    )
      return false;
    if (title && !normalizeText(track.title).includes(title)) return false;
    if (where.versions && !where.versions.some((kind) => track.kinds.includes(kind))) return false;
    if (where.explicit !== undefined && track.explicit !== where.explicit) return false;
    if (where.shorter_than_minutes && !(minutes! < where.shorter_than_minutes)) return false;
    if (where.longer_than_minutes && !(minutes! > where.longer_than_minutes)) return false;
    if (where.released_from && !(year! >= where.released_from)) return false;
    if (where.released_to && !(year! <= where.released_to)) return false;
    if (before && !(track.addedAt !== null && track.addedAt < before)) return false;
    if (after && !(track.addedAt !== null && track.addedAt >= after)) return false;
    if (where.played_within_days) {
      const last = context.taste.lastPlayed(track);
      if (last === undefined || last < now - where.played_within_days * DAY) return false;
    }
    if (where.affinity_below !== undefined && !(context.taste.score(track) < where.affinity_below))
      return false;
    if (where.affinity_above !== undefined && !(context.taste.score(track) > where.affinity_above))
      return false;
    return true;
  };
}

/** Lower is better: the original studio recording on its own album. */
const releasePenalty = (track: PlaylistTrack) =>
  track.kinds.filter((kind) => !PACKAGING_KINDS.has(kind)).length * 10 +
  (track.albumType === 'compilation' ? 4 : 0) +
  (track.kinds.includes('deluxe') ? 2 : 0) +
  (track.kinds.includes('remaster') || track.kinds.includes('mono') ? 1 : 0);

export function dedupeKey(track: PlaylistTrack, match: 'exact' | 'recording' | 'song') {
  if (!track.writable) return `${track.key}#${track.position}`;
  if (match === 'exact') return track.uri!;
  if (!track.titleKey || !track.artistKey) return track.uri!;
  return match === 'song' ? `${track.artistKey}|${track.titleKey}` : track.recordingKey;
}

export function dedupe(
  tracks: PlaylistTrack[],
  match: 'exact' | 'recording' | 'song',
  keep: 'first' | 'last' | 'best' = 'first',
) {
  const groups = new Map<string, PlaylistTrack[]>();
  const isrcs = new Map<string, string>();
  for (const track of tracks) {
    let key = dedupeKey(track, match);
    // The same ISRC is the same recording even when the titles are written differently.
    if (match !== 'exact' && track.isrc) {
      key = isrcs.get(track.isrc) ?? key;
      isrcs.set(track.isrc, key);
    }
    groups.set(key, [...(groups.get(key) ?? []), track]);
  }
  const kept = new Set<PlaylistTrack>();
  const duplicates: Array<{ kept: PlaylistTrack; removed: PlaylistTrack[] }> = [];
  for (const group of groups.values()) {
    const winner =
      keep === 'last'
        ? group.at(-1)!
        : keep === 'best'
          ? group.reduce((a, b) => (releasePenalty(b) < releasePenalty(a) ? b : a))
          : group[0]!;
    kept.add(winner);
    if (group.length > 1)
      duplicates.push({ kept: winner, removed: group.filter((track) => track !== winner) });
  }
  return { tracks: tracks.filter((track) => kept.has(track)), duplicates };
}

/** Largest per-artist count that keeps every artist within the share of what remains. */
export function shareCap(tracks: PlaylistTrack[], maxShare: number) {
  const counts = new Map<string, number>();
  for (const track of tracks) counts.set(track.artistKey, (counts.get(track.artistKey) ?? 0) + 1);
  for (let cap = Math.floor(maxShare * tracks.length); cap >= 1; cap--) {
    const total = [...counts.values()].reduce((sum, n) => sum + Math.min(n, cap), 0);
    if (cap <= maxShare * total + 1e-9) return cap;
  }
  return null;
}

function capped(
  tracks: PlaylistTrack[],
  key: (track: PlaylistTrack) => string,
  max: number,
  order: (tracks: PlaylistTrack[]) => PlaylistTrack[],
) {
  const seen = new Map<string, number>();
  const keep = new Set<PlaylistTrack>();
  for (const track of order(tracks)) {
    const value = key(track);
    const used = seen.get(value) ?? 0;
    if (value && used >= max) continue;
    seen.set(value, used + 1);
    keep.add(track);
  }
  return tracks.filter((track) => keep.has(track));
}

const insert = (
  tracks: PlaylistTrack[],
  added: PlaylistTrack[],
  at: 'start' | 'end' | 'spread' | number,
) => {
  if (at === 'start') return [...added, ...tracks];
  if (at === 'end') return [...tracks, ...added];
  if (typeof at === 'number') {
    const index = Math.min(at, tracks.length);
    return [...tracks.slice(0, index), ...added, ...tracks.slice(index)];
  }
  const out: PlaylistTrack[] = [];
  const step = (tracks.length + 1) / (added.length + 1);
  let next = 0;
  for (let i = 0; i <= tracks.length; i++) {
    while (next < added.length && i >= Math.round(step * (next + 1))) out.push(added[next++]!);
    if (i < tracks.length) out.push(tracks[i]!);
  }
  return [...out, ...added.slice(next)];
};

const compare = (a: string | number | null | undefined, b: string | number | null | undefined) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));

/** Runs operations strictly in the given order. Later operations win; the end result is checked. */
export function applyOperations(
  input: PlaylistTrack[],
  operations: Operation[],
  context: EngineContext,
): EngineResult {
  const { taste } = context;
  const steps: Step[] = [];
  const declared: Array<(tracks: PlaylistTrack[]) => Constraint> = [];
  let tracks = [...input];
  const added = (source: Source) =>
    (context.sources.get(source) ?? []).map((track) => ({ ...track, position: null }));
  const without = (pool: PlaylistTrack[], existing: PlaylistTrack[]) => {
    const known = new Set(existing.map((track) => track.recordingKey));
    const uris = new Set(existing.map((track) => track.uri));
    return dedupe(pool, 'recording').tracks.filter(
      (track) => track.writable && !known.has(track.recordingKey) && !uris.has(track.uri),
    );
  };
  const byTaste = (list: PlaylistTrack[]) => {
    const scores = new Map(list.map((track) => [track, taste.score(track)]));
    return [...list].sort((a, b) => scores.get(b)! - scores.get(a)!);
  };

  operations.forEach((operation, index) => {
    const before = tracks.length;
    let note: string | undefined;
    switch (operation.op) {
      case 'dedupe':
        tracks = dedupe(tracks, operation.match, operation.keep).tracks;
        break;
      case 'remove': {
        const hit = matcher(operation.where, context);
        tracks = tracks.filter((track) => !hit(track));
        break;
      }
      case 'keep': {
        const hit = matcher(operation.where, context);
        tracks = tracks.filter(hit);
        break;
      }
      case 'limit': {
        const { max_per_artist, max_per_album, max_artist_share } = operation;
        if (!max_per_artist && !max_per_album && !max_artist_share)
          throw new OperationError(
            'limit needs max_per_artist, max_per_album or max_artist_share.',
          );
        const order = operation.drop === 'least_liked' ? byTaste : (x: PlaylistTrack[]) => x;
        const limit = (key: 'artistKey' | 'albumKey', max: number, rule: string) => {
          tracks = capped(tracks, (track) => track[key], max, order);
          declared.push((final) => {
            const counts = new Map<string, number>();
            for (const x of final) if (x[key]) counts.set(x[key], (counts.get(x[key]) ?? 0) + 1);
            const over = [...counts.values()].filter((n) => n > max).length;
            return {
              rule,
              strict: false,
              satisfied: !over,
              ...(over ? { detail: `${over} over the limit after later operations` } : {}),
            };
          });
        };
        if (max_per_artist) limit('artistKey', max_per_artist, `max ${max_per_artist} per artist`);
        if (max_per_album) limit('albumKey', max_per_album, `max ${max_per_album} per album`);
        if (max_artist_share) {
          const cap = shareCap(tracks, max_artist_share);
          tracks = capped(tracks, (track) => track.artistKey, cap ?? 1, order);
          declared.push((final) => {
            const counts = new Map<string, number>();
            for (const x of final) counts.set(x.artistKey, (counts.get(x.artistKey) ?? 0) + 1);
            const top = Math.max(0, ...counts.values()) / Math.max(1, final.length);
            const satisfied = top <= max_artist_share + 1e-9;
            return {
              rule: `max artist share ${max_artist_share}`,
              strict: false,
              satisfied,
              ...(satisfied
                ? {}
                : { detail: `largest share is ${top.toFixed(2)}; too few different artists` }),
            };
          });
        }
        break;
      }
      case 'sort': {
        const value = {
          affinity: (x: PlaylistTrack) => taste.score(x),
          title: (x: PlaylistTrack) => x.titleKey || null,
          artist: (x: PlaylistTrack) => x.artistKey || null,
          album: (x: PlaylistTrack) => normalizeText(x.album) || null,
          release_date: (x: PlaylistTrack) => x.releaseDate,
          added_at: (x: PlaylistTrack) => x.addedAt,
          duration: (x: PlaylistTrack) => x.durationMs,
          last_played: (x: PlaylistTrack) => taste.lastPlayed(x) ?? null,
          plays: (x: PlaylistTrack) => taste.plays(x),
        }[operation.by];
        const descending =
          (operation.direction ??
            (['affinity', 'plays'].includes(operation.by) ? 'desc' : 'asc')) === 'desc';
        const keyed = tracks.map((track) => ({ track, value: value(track) }));
        const missing = keyed.filter((x) => x.value === null).length;
        if (missing) note = `${missing} without ${operation.by} placed last`;
        tracks = keyed
          .sort((a, b) =>
            a.value === null || b.value === null
              ? Number(a.value === null) - Number(b.value === null)
              : compare(a.value, b.value) * (descending ? -1 : 1),
          )
          .map((x) => x.track);
        break;
      }
      case 'shuffle': {
        const seed = operation.seed ?? context.seed + index;
        tracks = shuffled(tracks, seed);
        note = `seed ${seed}`;
        break;
      }
      case 'space': {
        const spacing = { artistGap: operation.artist_gap, albumGap: operation.album_gap };
        tracks = spaceOut(tracks, {
          ...spacing,
          keepFirst: operation.keep_first,
          keepLast: operation.keep_last,
        });
        declared.push((final) => {
          const found = spacingViolations(final, spacing);
          const total = found.artist.length + found.album.length;
          return {
            rule: `gap: artist ${operation.artist_gap}, album ${operation.album_gap}`,
            strict: operation.strict,
            satisfied: !total,
            ...(total
              ? {
                  detail: `${found.artist.length} artist and ${found.album.length} album repeats too close, first at index ${Math.min(...found.artist, ...found.album)}`,
                }
              : {}),
          };
        });
        break;
      }
      case 'move': {
        const hit = matcher(operation.where, context);
        const moved = tracks.filter(hit);
        note = `${moved.length} moved`;
        tracks = insert(
          tracks.filter((track) => !hit(track)),
          moved,
          operation.to,
        );
        break;
      }
      case 'move_range': {
        if (operation.from + operation.count > tracks.length)
          throw new OperationError(
            `move_range is outside the playlist of ${tracks.length} tracks.`,
          );
        const rest = [...tracks];
        const moved = rest.splice(operation.from, operation.count);
        tracks = insert(rest, moved, operation.to);
        break;
      }
      case 'add': {
        const pool = operation.skip_existing
          ? without(added(operation.from), tracks)
          : added(operation.from).filter((track) => track.writable);
        tracks = insert(tracks, pool.slice(0, operation.max_tracks), operation.at);
        break;
      }
      case 'set': {
        // Entries that stay keep their identity, so the write does not have to re-add them.
        const existing = new Map<string, PlaylistTrack[]>();
        for (const track of tracks)
          existing.set(track.key, [...(existing.get(track.key) ?? []), track]);
        tracks = added(operation.from)
          .filter((track) => track.writable)
          .map((track) => existing.get(track.key)?.shift() ?? track);
        break;
      }
      case 'trim': {
        const { max_minutes, max_tracks } = operation;
        if (!max_minutes && !max_tracks)
          throw new OperationError('trim needs max_minutes or max_tracks.');
        const order =
          operation.drop === 'least_liked'
            ? byTaste(tracks)
            : operation.drop === 'first'
              ? [...tracks].reverse()
              : tracks;
        const keep = new Set<PlaylistTrack>();
        let total = 0;
        for (const track of order) {
          if (max_tracks && keep.size >= max_tracks) break;
          if (max_minutes && total + (track.durationMs ?? 0) > max_minutes * 60_000) break;
          total += track.durationMs ?? 0;
          keep.add(track);
        }
        tracks = tracks.filter((track) => keep.has(track));
        break;
      }
      case 'extend': {
        const { to_minutes, to_tracks } = operation;
        if (!to_minutes && !to_tracks)
          throw new OperationError('extend needs to_minutes or to_tracks.');
        const target = to_minutes ? to_minutes * 60_000 : Infinity;
        const limit = to_tracks ?? Infinity;
        let total = totalMs(tracks);
        const out = [...tracks];
        for (const track of without(added(operation.from), tracks)) {
          if (out.length >= limit || total >= target) break;
          const next = total + (track.durationMs ?? 0);
          // Land as close to the target as whole tracks allow.
          if (next > target && next - target > target - total) continue;
          out.push(track);
          total = next;
        }
        tracks = out;
        const reached =
          (to_tracks === undefined || out.length >= to_tracks) &&
          (to_minutes === undefined || Math.abs(target - total) <= 180_000);
        declared.push(() => ({
          rule: `extend to ${to_minutes ? `${to_minutes} minutes` : `${to_tracks} tracks`}`,
          strict: false,
          satisfied: reached,
          ...(reached
            ? {}
            : {
                detail: `source ran out at ${out.length} tracks, ${Math.round(total / 60_000)} min`,
              }),
        }));
        break;
      }
      case 'refresh': {
        const wanted = Math.max(1, Math.round(tracks.length * operation.share));
        const seed = operation.seed ?? context.seed + index;
        const rank =
          operation.replace === 'random'
            ? shuffled(tracks, seed)
            : operation.replace === 'least_liked'
              ? byTaste(tracks).reverse()
              : operation.replace === 'oldest'
                ? [...tracks].sort((a, b) => (a.addedAt ?? Infinity) - (b.addedAt ?? Infinity))
                : [...tracks]
                    .filter((track) => taste.lastPlayed(track) !== undefined)
                    .sort((a, b) => taste.lastPlayed(b)! - taste.lastPlayed(a)!);
        const pool = without(added(operation.from), tracks);
        const out = new Set(
          rank.filter((track) => track.writable).slice(0, Math.min(wanted, pool.length)),
        );
        let next = 0;
        tracks = tracks.map((track) => (out.has(track) ? pool[next++]! : track));
        note = `${out.size} of ${wanted} replaced`;
        declared.push(() => ({
          rule: `refresh ${Math.round(operation.share * 100)}%`,
          strict: false,
          satisfied: out.size === wanted,
          ...(out.size === wanted
            ? {}
            : {
                detail:
                  pool.length < wanted
                    ? `source had only ${pool.length} new tracks`
                    : `only ${out.size} tracks qualified`,
              }),
        }));
        break;
      }
    }
    steps.push({ op: operation.op, before, after: tracks.length, ...(note ? { note } : {}) });
  });
  const constraints = declared.map((check) => check(tracks));
  return {
    tracks,
    steps,
    constraints,
    blocked: constraints.some((x) => x.strict && !x.satisfied),
  };
}

export const operationSources = (operations: Operation[]): Source[] =>
  operations.flatMap((operation) =>
    'from' in operation && typeof operation.from === 'object' ? [operation.from] : [],
  );
