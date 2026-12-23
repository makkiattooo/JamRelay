import * as z from 'zod/v4';
import { VERSION_KINDS } from '../music/versions.js';
import type { TasteProfile } from '../taste/profile.js';
import { random, spaceOut, spacingViolations } from './arrange.js';
import { totalMs } from './normalize.js';
import { dedupe, matcher, OperationError, WHERE_SCHEMA, type Constraint } from './operations.js';
import { SOURCE_SCHEMA, type Source } from './sources.js';
import type { PlaylistTrack } from './types.js';

export const PRESETS = [
  'daily_mix',
  'favorites',
  'discovery',
  'rediscover',
  'deep_cuts',
  'new_releases',
] as const;

export const BUILD_SCHEMA = {
  preset: z.enum(PRESETS).optional().describe('Starting point; explicit parameters win'),
  sources: z.array(SOURCE_SCHEMA).min(1).max(10).optional(),
  minutes: z.number().positive().max(6000).optional(),
  tracks: z.number().int().min(1).max(5000).optional().describe('Omit both to take everything'),
  discovery_share: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Part of tracks you have no record of; the rest is familiar'),
  exclude: WHERE_SCHEMA.optional(),
  exclude_versions: z.array(z.enum(VERSION_KINDS)).optional(),
  exclude_playlists: z.array(z.string()).max(20).optional(),
  avoid_played_days: z.number().int().min(1).max(3650).optional(),
  max_per_artist: z.number().int().min(1).optional(),
  max_per_album: z.number().int().min(1).optional(),
  artist_gap: z.number().int().min(0).max(50).optional(),
  dedupe: z.enum(['exact', 'recording', 'song']).optional(),
  rank: z
    .enum(['affinity', 'source'])
    .optional()
    .describe('What gets picked first: best liked, or source order'),
  order: z.enum(['picked', 'mixed', 'source', 'release_date']).optional(),
  variety: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('0 always picks the same best tracks; higher varies with the seed'),
  seed: z.number().int().min(0).optional(),
};
export type BuildInput = z.infer<z.ZodObject<typeof BUILD_SCHEMA>>;

const PRESET: Record<(typeof PRESETS)[number], BuildInput> = {
  daily_mix: {
    sources: [
      { type: 'top_tracks', range: 'short' },
      { type: 'saved_tracks' },
      { type: 'favorite_artists' },
    ],
    minutes: 90,
    discovery_share: 0.2,
    max_per_artist: 3,
    artist_gap: 3,
    variety: 0.5,
    avoid_played_days: 1,
    order: 'mixed',
  },
  favorites: {
    sources: [
      { type: 'top_tracks', range: 'long' },
      { type: 'top_tracks', range: 'medium' },
      { type: 'saved_tracks' },
    ],
    minutes: 90,
    max_per_artist: 4,
    artist_gap: 2,
    order: 'mixed',
  },
  discovery: {
    sources: [{ type: 'favorite_artists', artists: 20 }],
    minutes: 60,
    discovery_share: 1,
    max_per_artist: 2,
    artist_gap: 3,
    order: 'mixed',
  },
  rediscover: {
    sources: [{ type: 'top_tracks', range: 'long' }, { type: 'saved_tracks' }],
    minutes: 60,
    avoid_played_days: 60,
    max_per_artist: 2,
    artist_gap: 3,
    variety: 0.4,
    order: 'mixed',
  },
  deep_cuts: {
    sources: [{ type: 'favorite_artists', artists: 10 }],
    minutes: 60,
    discovery_share: 1,
    max_per_artist: 6,
    artist_gap: 2,
    order: 'mixed',
  },
  new_releases: {
    sources: [{ type: 'new_releases', artists: 20, days: 60 }],
    minutes: 60,
    max_per_artist: 3,
    artist_gap: 1,
    rank: 'source',
  },
};

/** Fills in the preset and defaults. The result is what the preview reports as used. */
export function resolveBuild(input: BuildInput): BuildInput & { sources: Source[] } {
  const given = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  );
  const base = input.preset ? { ...PRESET[input.preset] } : {};
  // A given length replaces the preset's, whichever unit either of them uses.
  if (input.tracks || input.minutes) {
    delete base.minutes;
    delete base.tracks;
  }
  const merged = { ...base, ...given } as BuildInput;
  if (!merged.sources) throw new OperationError('Give a preset or at least one source.');
  return merged as BuildInput & { sources: Source[] };
}

export type BuildContext = {
  taste: TasteProfile;
  sources: Map<Source, PlaylistTrack[]>;
  /** Content of exclude_playlists. */
  excluded: PlaylistTrack[];
  seed: number;
  now?: number;
};

/** Select, filter, rank, pick under the limits, then order. Every stage reports its numbers. */
export function buildTracks(input: BuildInput & { sources: Source[] }, context: BuildContext) {
  const { taste } = context;
  const now = context.now ?? Date.now();
  const all = input.sources.flatMap((source) =>
    (context.sources.get(source) ?? []).map((track) => ({ ...track, position: null })),
  );
  const unique = dedupe(
    all.filter((track) => track.writable),
    input.dedupe ?? 'recording',
    'best',
  ).tracks;
  const hit = input.exclude && matcher(input.exclude, { taste, now });
  const elsewhere = new Set(context.excluded.map((track) => track.recordingKey));
  const recent = input.avoid_played_days && now - input.avoid_played_days * 86_400_000;
  const dropped: Record<string, number> = {};
  const reject = (reason: string) => {
    dropped[reason] = (dropped[reason] ?? 0) + 1;
    return false;
  };
  const pool = unique.filter((track) => {
    if (taste.isExcluded(track)) return reject('your_exclusions');
    if (hit?.(track)) return reject('exclude');
    if (input.exclude_versions?.some((kind) => track.kinds.includes(kind)))
      return reject('exclude_versions');
    if (elsewhere.has(track.recordingKey)) return reject('exclude_playlists');
    if (recent && (taste.lastPlayed(track) ?? 0) >= recent) return reject('played_recently');
    return true;
  });

  const jitter = random(context.seed);
  const variety = input.variety ?? 0;
  const ranked = pool
    .map((track, index) => ({
      track,
      // Position in the sources stands in for taste when asked to follow the source order.
      value:
        (input.rank === 'source' ? 1 - index / Math.max(1, pool.length) : taste.score(track)) *
          (1 - variety) +
        jitter() * variety,
    }))
    .sort((a, b) => b.value - a.value)
    .map((x) => x.track);

  const maxTracks = input.tracks ?? Infinity;
  const maxMs = input.minutes ? input.minutes * 60_000 : Infinity;
  const picked = new Set<PlaylistTrack>();
  const perArtist = new Map<string, number>();
  const perAlbum = new Map<string, number>();
  let total = 0;
  const take = (from: PlaylistTrack[], tracks: number, ms: number) => {
    const startMs = total;
    let taken = 0;
    for (const track of from) {
      if (taken >= tracks || total - startMs >= ms) break;
      if (picked.has(track)) continue;
      if ((perArtist.get(track.artistKey) ?? 0) >= (input.max_per_artist ?? Infinity)) continue;
      if ((perAlbum.get(track.albumKey) ?? 0) >= (input.max_per_album ?? Infinity)) continue;
      const length = track.durationMs ?? 0;
      const used = total - startMs;
      if (used + length > ms && used + length - ms > ms - used) continue;
      picked.add(track);
      perArtist.set(track.artistKey, (perArtist.get(track.artistKey) ?? 0) + 1);
      perAlbum.set(track.albumKey, (perAlbum.get(track.albumKey) ?? 0) + 1);
      total += length;
      taken++;
    }
  };
  const isNew = (track: PlaylistTrack) => taste.familiarity(track) !== 'familiar';
  const share = input.discovery_share;
  if (share === undefined) take(ranked, maxTracks, maxMs);
  else {
    const base = maxTracks === Infinity && maxMs === Infinity ? ranked.length : maxTracks;
    const fresh = ranked.filter(isNew);
    take(fresh, Math.round(base * share), maxMs * share);
    take(
      ranked.filter((track) => !isNew(track)),
      base - picked.size,
      maxMs - total,
    );
  }
  let tracks = ranked.filter((track) => picked.has(track));
  const order = input.order ?? 'picked';
  if (order === 'source') tracks = pool.filter((track) => picked.has(track));
  if (order === 'release_date')
    tracks = [...tracks].sort((a, b) => (a.releaseDate ?? '9').localeCompare(b.releaseDate ?? '9'));
  if (order === 'mixed') {
    const next = random(context.seed + 1);
    tracks = tracks
      .map((track) => ({ track, value: next() }))
      .sort((a, b) => a.value - b.value)
      .map((x) => x.track);
  }
  if (input.artist_gap) tracks = spaceOut(tracks, { artistGap: input.artist_gap });

  const constraints: Constraint[] = [];
  const check = (rule: string, satisfied: boolean, detail: string) =>
    constraints.push({ rule, strict: false, satisfied, ...(satisfied ? {} : { detail }) });
  if (input.minutes)
    check(
      `${input.minutes} minutes`,
      Math.abs(totalMs(tracks) - maxMs) <= Math.max(180_000, maxMs * 0.03),
      `reached ${Math.round(totalMs(tracks) / 60_000)} min; not enough matching tracks`,
    );
  if (input.tracks)
    check(
      `${input.tracks} tracks`,
      tracks.length === input.tracks,
      `found ${tracks.length}; not enough matching tracks`,
    );
  const discovered = tracks.filter(isNew).length;
  if (share !== undefined && tracks.length) {
    const actual = discovered / tracks.length;
    check(
      `discovery share ${share}`,
      Math.abs(actual - share) <= Math.max(0.05, 1 / tracks.length),
      `actual share is ${actual.toFixed(2)}`,
    );
  }
  if (input.artist_gap) {
    const close = spacingViolations(tracks, { artistGap: input.artist_gap }).artist.length;
    check(`artist gap ${input.artist_gap}`, !close, `${close} repeats are closer`);
  }
  return {
    tracks,
    constraints,
    selection: {
      found: all.length,
      unique: unique.length,
      eligible: pool.length,
      picked: tracks.length,
      familiar: tracks.length - discovered,
      new: discovered,
      ...(Object.keys(dropped).length ? { left_out: dropped } : {}),
    },
  };
}
