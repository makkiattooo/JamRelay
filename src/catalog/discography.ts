import { normalizeText, normalizeTitle, type MusicCandidate } from '../music/normalize.js';
import { parseTitle } from '../music/versions.js';
import { toPlaylistTrack } from '../playlists/normalize.js';
import type { PlaylistTrack } from '../playlists/types.js';
import type { CatalogAlbum } from '../providers/capabilities.js';
import { CapabilityUnavailableError } from '../providers/errors.js';
import type { ProviderConnection } from '../providers/types.js';
import { mapLimit } from '../utils/concurrency.js';
import { CATALOG_TTL, readCache, writeCache } from './cache.js';

export const RELEASE_TYPES = ['album', 'ep', 'single', 'compilation', 'appears_on'] as const;
export type ReleaseType = (typeof RELEASE_TYPES)[number];
export type Release = {
  id: string;
  uri: string;
  title: string;
  artist: string;
  type: ReleaseType;
  releaseDate: string | null;
  tracks: number | null;
  /** Deluxe, remaster, live and similar, read from the title. */
  editions: string[];
  /** Releases with the same key are editions of one another. */
  workKey: string;
};

const scoped = (connection: ProviderConnection, key: string) =>
  `${connection.summary.provider}:${connection.summary.connectionId}:${key}`;
const unavailable = (connection: ProviderConnection) =>
  new CapabilityUnavailableError(
    'catalog',
    connection.summary.provider,
    connection.summary.connectionId,
  );

/** Spotify files EPs under "single"; four or more tracks is the usual industry line. */
export function releaseType(album: CatalogAlbum): ReleaseType {
  if (album.group === 'appears_on') return 'appears_on';
  if (album.type === 'compilation') return 'compilation';
  if (album.type === 'single')
    return (album.totalTracks ?? 1) >= 4 || /\bEP\b/.test(album.name) ? 'ep' : 'single';
  return 'album';
}

const toRelease = (album: CatalogAlbum): Release => ({
  id: album.id,
  uri: String(album.metadata?.providerUri ?? album.id),
  title: album.name,
  artist: album.artists.map((artist) => artist.name).join(', '),
  type: releaseType(album),
  releaseDate: album.releaseDate ?? null,
  tracks: album.totalTracks ?? null,
  editions: parseTitle(album.name).kinds,
  workKey: `${normalizeText(album.artists[0]?.name ?? '')}|${normalizeTitle(album.name)}`,
});

/** The provider refuses further requests for now, because of its rate limit or daily quota. */
export const isLimited = (error: unknown) => (error as { status?: number } | null)?.status === 429;

/**
 * Up to 20 releases with at most two requests: enough to sample an artist. A complete
 * discography takes one request per ten releases and is only read when asked for.
 */
export async function getSomeReleases(
  connection: ProviderConnection,
  artistId: string,
): Promise<Release[]> {
  const read = connection.catalog?.getArtistAlbums?.bind(connection.catalog);
  if (!read) throw unavailable(connection);
  const key = scoped(connection, `latest:${artistId}`);
  const cached = readCache<Release[]>(key);
  if (cached) return cached;
  try {
    const out: Release[] = [];
    for (const group of ['album', 'single'])
      out.push(
        ...(await read(artistId, { groups: [group], limit: 10, offset: 0 })).items.map(toRelease),
      );
    writeCache(key, out, CATALOG_TTL.latest);
    return out;
  } catch (error) {
    if (!isLimited(error)) throw error;
    const old =
      readCache<Release[]>(key, { stale: true }) ??
      readCache<Release[]>(scoped(connection, `discography:${artistId}:false`), { stale: true });
    if (!old) throw error;
    return old;
  }
}

/** Every release of an artist, newest first. Cached for three days. */
export async function getDiscography(
  connection: ProviderConnection,
  artistId: string,
  options: { appearances?: boolean; fresh?: boolean } = {},
): Promise<Release[]> {
  const read = connection.catalog?.getArtistAlbums?.bind(connection.catalog);
  if (!read) throw unavailable(connection);
  const key = scoped(connection, `discography:${artistId}:${Boolean(options.appearances)}`);
  const cached = options.fresh ? undefined : readCache<Release[]>(key);
  if (cached) return cached;
  const groups = ['album', 'single', 'compilation', ...(options.appearances ? ['appears_on'] : [])];
  const first = await read(artistId, { groups, limit: 10, offset: 0 });
  const offsets: number[] = [];
  for (let offset = 10; offset < Math.min(first.total ?? 0, 1000); offset += 10)
    offsets.push(offset);
  const rest = await mapLimit(offsets, { concurrency: 4 }, (offset) =>
    read(artistId, { groups, limit: 10, offset }),
  );
  const releases = new Map<string, Release>();
  for (const album of [first, ...rest].flatMap((page) => page.items))
    if (!releases.has(album.id)) releases.set(album.id, toRelease(album));
  const out = [...releases.values()].sort((a, b) =>
    (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''),
  );
  writeCache(key, out, CATALOG_TTL.discography);
  return out;
}

type StoredAlbum = { release: Release; tracks: MusicCandidate[] };

/** Albums with all their tracks. Cached; unknown albums are left out. */
export async function getAlbumsWithTracks(
  connection: ProviderConnection,
  ids: string[],
): Promise<Array<{ release: Release; tracks: PlaylistTrack[] }>> {
  const catalog = connection.catalog;
  if (!catalog?.getAlbums || !catalog.getAlbumTracks) throw unavailable(connection);
  const wanted = [...new Set(ids)];
  const found = new Map<string, StoredAlbum>();
  const missing: string[] = [];
  for (const id of wanted) {
    const cached = readCache<StoredAlbum>(scoped(connection, `album:${id}`));
    if (cached) found.set(id, cached);
    else missing.push(id);
  }
  const albums = missing.length ? await catalog.getAlbums(missing) : [];
  await mapLimit(missing, { concurrency: 4 }, async (id, index) => {
    const album = albums[index];
    if (!album) return;
    const tracks = [...(album.tracks?.items ?? [])];
    const total = album.tracks?.total ?? album.totalTracks ?? tracks.length;
    while (tracks.length < total) {
      const page = await catalog.getAlbumTracks!(id, { limit: 50, offset: tracks.length });
      if (!page.items.length) break;
      tracks.push(...page.items);
    }
    const value: StoredAlbum = {
      release: toRelease(album),
      // Album listings do not repeat the album on each track, so it is put back here.
      tracks: tracks.map((track) => ({
        ...track,
        album: {
          id: album.id,
          name: album.name,
          release_date: album.releaseDate,
          type: album.type,
        },
      })),
    };
    writeCache(scoped(connection, `album:${id}`), value, CATALOG_TTL.album);
    found.set(id, value);
  });
  return wanted.flatMap((id) => {
    const value = found.get(id);
    return value
      ? [{ release: value.release, tracks: value.tracks.map((track) => toPlaylistTrack(track)) }]
      : [];
  });
}

/** One release per work: the plain edition if there is one, otherwise the earliest. */
export function primaryEditions(releases: Release[]): Release[] {
  const works = new Map<string, Release>();
  for (const release of releases) {
    const current = works.get(release.workKey);
    const better =
      !current ||
      release.editions.length < current.editions.length ||
      (release.editions.length === current.editions.length &&
        (release.releaseDate ?? '9') < (current.releaseDate ?? '9'));
    if (better) works.set(release.workKey, release);
  }
  const kept = new Set(works.values());
  return releases.filter((release) => kept.has(release));
}
