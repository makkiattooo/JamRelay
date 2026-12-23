import { normalizeText, normalizeTitle } from '../music/normalize.js';
import { albumKinds, PACKAGING_KINDS, parseTitle } from '../music/versions.js';
import type { PlaylistTrack } from './types.js';

export const recordingKey = (title: string, artist: string, album = '') => {
  const kinds = [...new Set([...parseTitle(title).kinds, ...albumKinds(album)])]
    .filter((kind) => !PACKAGING_KINDS.has(kind))
    .sort();
  return [normalizeText(artist), normalizeTitle(title), ...kinds].join('|');
};

const time = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Date.parse(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : null;
};

/** Accepts a catalog track or a playlist item wrapping one, from any provider adapter. */
export function toPlaylistTrack(value: any, position: number | null = null): PlaylistTrack {
  const x = value?.item ?? value?.track ?? (value && 'addedAt' in value ? null : value) ?? {};
  const metadata = x.metadata ?? {};
  const given: string | null = x.uri ?? metadata.providerUri ?? null;
  // What the provider takes back when the track is written: a Spotify URI, elsewhere the ID.
  const uri = given?.startsWith('spotify:') ? given : x.id ? String(x.id) : given;
  const title = String(x.name ?? '');
  const artists = (x.artists ?? []).map((a: any) => ({ id: a.id, name: String(a.name ?? '') }));
  const artist = artists[0]?.name ?? '';
  const album = String(x.album?.name ?? '');
  const type = x.type ?? metadata.mediaType ?? 'track';
  const writable = Boolean(uri) && !x.is_local && type === 'track';
  const duration = x.duration_ms ?? metadata.durationMs;
  return {
    key: writable ? uri! : `fixed:${uri ?? ''}`,
    uri,
    id: x.id ?? null,
    title,
    titleKey: normalizeTitle(title),
    artists,
    artist,
    artistKey: normalizeText(artist),
    album,
    albumId: x.album?.id ?? null,
    albumKey: x.album?.id ?? normalizeText(album),
    albumType: x.album?.type ?? null,
    releaseDate: x.album?.release_date ?? null,
    durationMs: Number.isFinite(duration) ? duration : null,
    explicit: x.explicit ?? metadata.explicit ?? null,
    isrc: x.external_ids?.isrc ?? metadata.isrc ?? null,
    addedAt: time(value?.addedAt ?? value?.added_at),
    kinds: [...new Set([...parseTitle(title).kinds, ...albumKinds(album)])],
    recordingKey: recordingKey(title, artist, album),
    writable,
    position,
  };
}

export const toPlaylistTracks = (items: unknown[]) =>
  items.map((item, index) => toPlaylistTrack(item, index));

export const totalMs = (tracks: PlaylistTrack[]) =>
  tracks.reduce((sum, track) => sum + (track.durationMs ?? 0), 0);
