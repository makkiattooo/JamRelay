import { isDatabaseInitialized } from '../db/database.js';
import { normalizeText } from '../music/normalize.js';
import { recordingKey } from '../playlists/normalize.js';
import type { PlaylistTrack } from '../playlists/types.js';
import { creditedArtists, requireDatabase } from './history.js';
import { listPreferences, type Preference } from './preferences.js';

/**
 * How much each observation says about liking a track. The weights add up to 1.
 * Artist affinity carries over to tracks that were never observed themselves.
 */
const WEIGHTS = { top: 0.3, plays: 0.2, saved: 0.15, playlists: 0.1, artist: 0.25 };
const RANGE_WEIGHT: Record<string, number> = { top_short: 1, top_medium: 0.85, top_long: 0.7 };
const HALF_LIFE_DAYS = 90;
const DAY = 86_400_000;

type TrackSignal = {
  top: number;
  topReason?: string;
  plays: number;
  weight: number;
  last?: number;
  saved: boolean;
  playlists: number;
};
type ArtistSignal = { id?: string; name: string; top: number; followed: boolean; mass: number };

export type Familiarity = 'familiar' | 'known_artist' | 'new';
export type Explanation = {
  score: number;
  familiarity: Familiarity;
  reasons: string[];
  /** Share of the signals that could be checked. Low means the score is a guess. */
  confidence: number;
};

const RANGE_NAME: Record<string, string> = {
  top_short: 'last 4 weeks',
  top_medium: 'last 6 months',
  top_long: 'last year',
};

/** Everything JamRelay has observed about one account, ready for scoring. Read-only. */
export class TasteProfile {
  private tracks = new Map<string, TrackSignal>();
  private artists = new Map<string, ArtistSignal>();
  private savedAlbums = new Set<string>();
  private preferences = new Map<string, Preference>();
  private synced = new Set<string>();
  private maxMass = 1;
  private scores = new WeakMap<PlaylistTrack, number>();

  static empty() {
    return new TasteProfile();
  }

  /** Never fails for lack of data: without a database or a sync the profile is empty. */
  static load(connectionId: string, now = Date.now()): TasteProfile {
    const profile = new TasteProfile();
    if (!isDatabaseInitialized()) return profile;
    const db = requireDatabase();
    for (const row of db
      .prepare(
        'SELECT source FROM sync_state WHERE connection_id=? AND last_success_at IS NOT NULL',
      )
      .all(connectionId) as Array<{ source: string }>)
      profile.synced.add(row.source.split(':')[0]!);

    for (const row of db
      .prepare(
        `SELECT source,item_type type,item_id id,title,artist,artist_id artistId,album,position
         FROM taste_items WHERE connection_id=?`,
      )
      .iterate(connectionId) as Iterable<any>) {
      if (row.type === 'album') {
        profile.savedAlbums.add(row.id);
        profile.artist(row.artist, row.artistId).mass += 2;
        continue;
      }
      if (row.type === 'artist') {
        const artist = profile.artist(row.title, row.id);
        if (row.source === 'followed_artists') artist.followed = true;
        else artist.top = Math.max(artist.top, rankScore(row));
        continue;
      }
      const signal = profile.track(row.title, row.artist, row.album);
      const artist = profile.artist(row.artist, row.artistId);
      if (row.source === 'saved_tracks') {
        signal.saved = true;
        artist.mass += 1;
      } else if (row.source.startsWith('playlist:')) {
        signal.playlists++;
        artist.mass += 0.5;
      } else {
        const score = rankScore(row);
        artist.mass += 2 * score;
        if (score > signal.top) {
          signal.top = score;
          signal.topReason = `#${row.position + 1} in your top tracks, ${RANGE_NAME[row.source]}`;
        }
      }
    }
    for (const row of db
      .prepare(
        `SELECT title,artist,album,artist_id artistId,occurred_at at,evidence_json evidence
         FROM listening_events
         WHERE connection_id=? AND event_type='played'`,
      )
      .iterate(connectionId) as Iterable<any>) {
      // Stored plays name every credited artist; scoring goes by the first.
      const first = creditedArtists(row)[0]!;
      const signal = profile.track(row.title, first, row.album ?? '');
      const weight = 0.5 ** (Math.max(0, now - row.at) / DAY / HALF_LIFE_DAYS);
      signal.plays++;
      signal.weight += weight;
      signal.last = Math.max(signal.last ?? 0, row.at);
      profile.artist(first, row.artistId).mass += weight;
    }
    for (const item of listPreferences(connectionId))
      profile.preferences.set(`${item.type}:${item.id}`, item.preference);
    for (const artist of profile.artists.values())
      profile.maxMass = Math.max(profile.maxMass, artist.mass);
    return profile;
  }

  private track(title: string, artist: string, album: string | null): TrackSignal {
    const key = recordingKey(title, artist, album ?? '');
    let value = this.tracks.get(key);
    if (!value) {
      value = { top: 0, plays: 0, weight: 0, saved: false, playlists: 0 };
      this.tracks.set(key, value);
    }
    return value;
  }
  private artist(name: string, id?: string | null): ArtistSignal {
    const key = normalizeText(name);
    let value = this.artists.get(key);
    if (!value) {
      value = { name, top: 0, followed: false, mass: 0 };
      this.artists.set(key, value);
    }
    value.id ??= id ?? undefined;
    return value;
  }

  /** Which observations exist at all. Missing ones mean "unknown", not "no". */
  coverage() {
    const has = (...sources: string[]) => sources.some((source) => this.synced.has(source));
    return {
      history: has('history'),
      top_items: has('top_short', 'top_medium', 'top_long'),
      saved_tracks: has('saved_tracks'),
      saved_albums: has('saved_albums'),
      followed_artists: has('followed_artists'),
      playlists: has('playlist'),
    };
  }

  private artistScore(key: string) {
    const signal = this.artists.get(key);
    if (!signal) return 0;
    const mass = Math.log1p(signal.mass) / Math.log1p(this.maxMass);
    return Math.min(1, 0.45 * signal.top + 0.15 * Number(signal.followed) + 0.4 * mass);
  }

  private preference(track: PlaylistTrack): Preference | undefined {
    const found = [
      this.preferences.get(`track:${track.id}`),
      this.preferences.get(`album:${track.albumId}`),
      ...track.artists.map((artist) => this.preferences.get(`artist:${artist.id}`)),
    ].filter(Boolean) as Preference[];
    // The most restrictive wish wins, except that a wish for the track itself goes first.
    const own = this.preferences.get(`track:${track.id}`);
    return own ?? (['exclude', 'dislike', 'like'] as const).find((x) => found.includes(x));
  }

  isExcluded = (track: PlaylistTrack) => this.preference(track) === 'exclude';
  lastPlayed = (track: PlaylistTrack) => this.tracks.get(track.recordingKey)?.last;
  plays = (track: PlaylistTrack) => this.tracks.get(track.recordingKey)?.plays ?? 0;

  familiarity(track: PlaylistTrack): Familiarity {
    const signal = this.tracks.get(track.recordingKey);
    if (signal || (track.albumId && this.savedAlbums.has(track.albumId))) return 'familiar';
    return this.artists.has(track.artistKey) ? 'known_artist' : 'new';
  }

  score(track: PlaylistTrack): number {
    let value = this.scores.get(track);
    if (value === undefined) {
      value = this.explain(track).score;
      this.scores.set(track, value);
    }
    return value;
  }

  explain(track: PlaylistTrack): Explanation {
    const signal = this.tracks.get(track.recordingKey);
    const reasons: string[] = [];
    const artist = this.artistScore(track.artistKey);
    const albumSaved = Boolean(track.albumId && this.savedAlbums.has(track.albumId));
    const parts = {
      top: signal?.top ?? 0,
      plays: signal ? Math.min(1, Math.log1p(signal.weight) / Math.log1p(15)) : 0,
      saved: signal?.saved ? 1 : albumSaved ? 0.6 : 0,
      playlists: Math.min(1, (signal?.playlists ?? 0) / 3),
      artist,
    };
    const seen = this.coverage();
    const known = {
      top: seen.top_items,
      plays: seen.history,
      saved: seen.saved_tracks,
      playlists: seen.playlists,
      artist: this.artists.size > 0,
    };
    let score = 0;
    let available = 0;
    for (const key of Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>) {
      if (!known[key] && !parts[key]) continue;
      available += WEIGHTS[key];
      score += WEIGHTS[key] * parts[key];
    }
    score = available ? score / available : 0;
    if (signal?.topReason) reasons.push(signal.topReason);
    if (signal?.plays) reasons.push(`${signal.plays} recorded plays`);
    if (signal?.saved) reasons.push('in your saved tracks');
    else if (albumSaved) reasons.push('album is saved');
    if (signal?.playlists) reasons.push(`in ${signal.playlists} of your playlists`);
    if (artist >= 0.5) reasons.push(`${track.artist} is one of your favourite artists`);
    else if (artist >= 0.15) reasons.push(`you listen to ${track.artist}`);
    const preference = this.preference(track);
    if (preference === 'like') score = Math.min(1, score + 0.3);
    if (preference === 'dislike') score *= 0.3;
    if (preference === 'exclude') score = 0;
    if (preference) reasons.unshift(`you set: ${preference}`);
    if (!reasons.length) reasons.push('nothing observed about this track or artist');
    return {
      score: Math.round(score * 1000) / 1000,
      familiarity: this.familiarity(track),
      reasons,
      confidence: Math.round(available * 100) / 100,
    };
  }

  favouriteArtists(limit: number) {
    return [...this.artists.entries()]
      .map(([key, value]) => {
        const wish = value.id ? this.preferences.get(`artist:${value.id}`) : undefined;
        return {
          id: value.id,
          name: value.name,
          score: this.artistScore(key) + (wish === 'like' ? 0.3 : 0),
          followed: value.followed,
          blocked: wish === 'exclude' || wish === 'dislike',
        };
      })
      .filter((artist) => !artist.blocked && artist.score > 0)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, limit)
      .map(({ blocked: _, score, ...artist }) => ({
        ...artist,
        score: Math.round(Math.min(1, score) * 1000) / 1000,
      }));
  }
}

const rankScore = (row: { source: string; position: number }) =>
  (RANGE_WEIGHT[row.source] ?? 0.5) * (1 - Math.min(row.position, 49) / 60);
