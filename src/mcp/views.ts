import * as z from 'zod/v4';
import type { Release } from '../catalog/discography.js';
import { toPlaylistTrack } from '../playlists/normalize.js';
import type { PlaylistTrack } from '../playlists/types.js';

export type Detail = 'compact' | 'full';
export const detail = z.enum(['compact', 'full']).default('compact');
export const limit = (fallback: number, max: number) =>
  z.number().int().min(1).max(max).default(fallback);
export const offset = z.number().int().min(0).default(0);

export const clock = (ms: number | null | undefined) =>
  ms == null
    ? null
    : `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;
export const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);

export const trackView = (value: PlaylistTrack, level: Detail = 'compact') => ({
  uri: value.uri,
  title: value.title,
  artist: value.artists.map((artist) => artist.name).join(', '),
  ...(level === 'full'
    ? {
        album: value.album || null,
        album_id: value.albumId,
        artist_ids: value.artists.flatMap((artist) => artist.id ?? []),
        length: clock(value.durationMs),
        released: value.releaseDate,
        explicit: value.explicit || null,
        isrc: value.isrc,
        versions: value.kinds.length ? value.kinds : null,
        added_at: iso(value.addedAt)?.slice(0, 10) ?? null,
        ...(value.writable ? {} : { cannot_be_re_added: true }),
      }
    : {}),
});
export const rawTrackView = (value: unknown, level: Detail = 'compact') =>
  trackView(toPlaylistTrack(value), level);

export const releaseView = (release: Release) => ({
  uri: release.uri,
  title: release.title,
  type: release.type,
  released: release.releaseDate,
  tracks: release.tracks,
  ...(release.editions.length ? { editions: release.editions } : {}),
  ...(release.type === 'appears_on' || release.type === 'compilation'
    ? { artist: release.artist }
    : {}),
});
export const albumView = (album: any) => ({
  uri: album.metadata?.providerUri ?? album.id,
  title: album.name,
  artist: (album.artists ?? []).map((artist: any) => artist.name).join(', '),
  type: album.type,
  released: album.releaseDate,
  tracks: album.totalTracks,
});
export const artistView = (artist: any) => ({
  uri: artist.metadata?.providerUri ?? artist.uri ?? artist.id,
  name: artist.name,
});
export const playlistView = (playlist: any, level: Detail = 'compact') => ({
  id: playlist.id,
  name: playlist.name,
  tracks: playlist.trackCount,
  owner: playlist.metadata?.owner,
  ...(level === 'full'
    ? {
        description: playlist.description || null,
        public: playlist.public,
        collaborative: playlist.collaborative || null,
        url: playlist.metadata?.providerUrl,
        revision: playlist.metadata?.providerSnapshotId,
      }
    : {}),
});

/** One slice of a list that is already in memory. */
export const pageOf = <T, R>(
  items: T[],
  args: { limit: number; offset: number },
  view: (x: T) => R,
) => ({
  total: items.length,
  items: items.slice(args.offset, args.offset + args.limit).map(view),
  ...(args.offset + args.limit < items.length ? { next_offset: args.offset + args.limit } : {}),
});
/** One page as the provider returned it. */
export const providerPage = (
  page: any,
  args: { limit: number; offset: number },
  view: (x: any) => unknown,
) => {
  const total = page?.total ?? page?.items?.length ?? 0;
  const next = args.offset + args.limit;
  return {
    total,
    items: (page?.items ?? []).filter(Boolean).map(view),
    ...(next < total || (page?.total === undefined && page?.next) ? { next_offset: next } : {}),
  };
};
