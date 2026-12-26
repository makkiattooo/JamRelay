/**
 * Public facts the music services no longer give out: tempo and key from ReccoBeats,
 * lyrics from LRCLIB. Both are free and need no account. Answers are cached.
 */
import { getDatabase, isDatabaseInitialized } from '../db/database.js';
import { ApiError } from '../http/errors.js';
import { toolContext } from '../mcp/context.js';
import { APP_VERSION } from '../version.js';
import { normalizeText } from './normalize.js';

export type AudioFeatures = {
  tempo: number;
  /** 0 = C … 11 = B, -1 = unknown. */
  key: number;
  /** 1 = major, 0 = minor. */
  mode: number;
  energy: number;
  danceability: number;
  valence: number;
  acousticness: number;
  instrumentalness: number;
  loudness: number;
};
export type Lyrics = { plain: string | null; synced: string | null; instrumental: boolean };
/** How a recording is looked up: by ISRC, or by Spotify ID when it has none. */
export type FeatureRef = { isrc?: string | null; spotifyId?: string | null };

export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const keyName = ({ key, mode }: Pick<AudioFeatures, 'key' | 'mode'>) =>
  NOTES[key] ? `${NOTES[key]} ${mode === 1 ? 'major' : 'minor'}` : null;

const AGENT = `JamRelay/${APP_VERSION} (https://github.com/makkiattooo/JamRelay)`;
/** ReccoBeats refuses more. */
const BATCH = 40;
/** Unknown recordings are asked about again after this; known ones never change. */
const MISS_TTL = 7 * 86_400_000;
const MAX_LYRICS = 20_000;
const LRCLIB_GAP = 250;
let lrclibAfter = 0;

async function request(source: string, url: string): Promise<any> {
  const own = AbortSignal.timeout(10_000);
  const outer = toolContext.get()?.signal;
  const response = await fetch(url, {
    headers: { 'User-Agent': AGENT, Accept: 'application/json' },
    signal: outer ? AbortSignal.any([outer, own]) : own,
  });
  if (response.status === 404) return null;
  if (response.status === 429)
    throw new ApiError(
      429,
      'RATE_LIMIT_EXCEEDED',
      `${source} asks to slow down. Retry later.`,
      null,
      Number(response.headers.get('retry-after')) || 30,
    );
  if (!response.ok)
    throw new ApiError(502, 'UPSTREAM_ERROR', `${source} answered ${response.status}.`);
  return response.json();
}

type Kind = 'features' | 'lyrics';
/** undefined: never asked, or worth asking again. null: the source does not know it. */
function cached<T>(kind: Kind, key: string): T | null | undefined {
  if (!isDatabaseInitialized()) return undefined;
  const row = getDatabase()
    .prepare('SELECT value_json v, fetched_at t FROM enrichment_cache WHERE kind=? AND cache_key=?')
    .get(kind, key) as { v: string | null; t: number } | undefined;
  if (!row) return undefined;
  if (row.v === null) return Date.now() - row.t < MISS_TTL ? null : undefined;
  return JSON.parse(row.v) as T;
}
function remember(kind: Kind, key: string, value: unknown) {
  if (!isDatabaseInitialized()) return;
  getDatabase()
    .prepare(
      `INSERT INTO enrichment_cache (kind, cache_key, value_json, fetched_at) VALUES (?,?,?,?)
       ON CONFLICT(kind, cache_key) DO UPDATE SET value_json=excluded.value_json, fetched_at=excluded.fetched_at`,
    )
    .run(kind, key, value === null ? null : JSON.stringify(value), Date.now());
}

const featureKey = (ref: FeatureRef) => ref.isrc?.toUpperCase() || ref.spotifyId || null;

async function byKey(keys: string[]) {
  const found = new Map<string, AudioFeatures | null>();
  const wanted: string[] = [];
  for (const key of new Set(keys)) {
    const hit = cached<AudioFeatures>('features', key);
    if (hit === undefined) wanted.push(key);
    else found.set(key, hit);
  }
  for (let at = 0; at < wanted.length; at += BATCH) {
    const ids = wanted.slice(at, at + BATCH);
    const body = await request(
      'ReccoBeats',
      `https://api.reccobeats.com/v1/audio-features?ids=${ids.map(encodeURIComponent).join(',')}`,
    );
    const answers = new Map<string, AudioFeatures>();
    for (const item of body?.content ?? []) {
      const { id: _, href, isrc, ...features } = item;
      for (const key of [
        String(isrc ?? '').toUpperCase(),
        String(href ?? '')
          .split('/')
          .pop()!,
      ])
        if (key && !answers.has(key)) answers.set(key, features as AudioFeatures);
    }
    for (const id of ids) {
      const value = answers.get(id) ?? null;
      remember('features', id, value);
      found.set(id, value);
    }
  }
  return found;
}

/** Features in the order of the refs; null where nothing is known. */
export async function audioFeatures(refs: FeatureRef[]): Promise<Array<AudioFeatures | null>> {
  const first = await byKey(refs.flatMap((ref) => featureKey(ref) ?? []));
  // Releases of one song differ in ISRC, so a miss is asked again by Spotify ID.
  const retry = refs.flatMap((ref) =>
    ref.isrc && ref.spotifyId && !first.get(featureKey(ref)!) ? [ref.spotifyId] : [],
  );
  const second = await byKey(retry);
  return refs.map(
    (ref) => first.get(featureKey(ref) ?? '') ?? second.get(ref.spotifyId ?? '') ?? null,
  );
}

/** Lyrics are written by strangers: drop characters that can hide instructions. */
const clean = (text: unknown) =>
  typeof text === 'string' && text
    ? text
        .replace(
          /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu,
          '',
        )
        .slice(0, MAX_LYRICS)
    : null;

export async function lyrics(track: {
  artist: string;
  title: string;
  durationMs?: number | null;
}): Promise<Lyrics | null> {
  const key = `${normalizeText(track.artist)}|${normalizeText(track.title)}`;
  const hit = cached<Lyrics>('lyrics', key);
  if (hit !== undefined) return hit;
  const query = new URLSearchParams({ artist_name: track.artist, track_name: track.title });
  const get = async (extra = '') => {
    const wait = lrclibAfter - Date.now();
    lrclibAfter = Math.max(Date.now(), lrclibAfter) + LRCLIB_GAP;
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    return request('LRCLIB', `https://lrclib.net/api/get?${query}${extra}`);
  };
  // The duration picks the right recording, but must be within seconds, so fall back without it.
  const body =
    (track.durationMs ? await get(`&duration=${Math.round(track.durationMs / 1000)}`) : null) ??
    (await get());
  const value: Lyrics | null = body
    ? {
        plain: clean(body.plainLyrics),
        synced: clean(body.syncedLyrics),
        instrumental: Boolean(body.instrumental),
      }
    : null;
  remember('lyrics', key, value);
  return value;
}
