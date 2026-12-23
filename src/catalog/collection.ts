import { dedupe } from '../playlists/operations.js';
import type { PlaylistTrack } from '../playlists/types.js';
import type { ProviderConnection } from '../providers/types.js';
import type { VersionKind } from '../music/versions.js';
import {
  getAlbumsWithTracks,
  getDiscography,
  primaryEditions,
  type ReleaseType,
} from './discography.js';

export type CollectionOptions = {
  types: ReleaseType[];
  /** Count deluxe, live and remastered releases separately instead of one per work. */
  allEditions?: boolean;
  excludeVersions?: VersionKind[];
  maxReleases?: number;
};

/** Every different recording of an artist, once, with the releases it appears on. */
export async function collectRecordings(
  connection: ProviderConnection,
  artist: { id: string; key: string },
  options: CollectionOptions,
) {
  const all = await getDiscography(connection, artist.id, {
    appearances: options.types.includes('appears_on'),
  });
  const wanted = all.filter((release) => options.types.includes(release.type));
  const releases = (options.allEditions ? wanted : primaryEditions(wanted)).slice(
    0,
    options.maxReleases ?? 200,
  );
  const albums = await getAlbumsWithTracks(
    connection,
    releases.map((release) => release.id),
  );
  const tracks = albums.flatMap(({ release, tracks: list }) =>
    list.filter(
      (track) =>
        // On samplers and other people's albums only the artist's own tracks count.
        (release.type !== 'appears_on' && release.type !== 'compilation') ||
        track.artists.some((credit) => credit.id === artist.id),
    ),
  );
  const chosen = tracks.filter(
    (track) => !options.excludeVersions?.some((kind) => track.kinds.includes(kind)),
  );
  return {
    albums,
    recordings: dedupe(chosen, 'recording', 'best').tracks,
    considered: tracks.length,
    truncated: wanted.length > 0 && releases.length === (options.maxReleases ?? 200),
  };
}

/**
 * Two different questions: which recordings are missing, and which releases are complete.
 * A single is "complete" when its song is owned from the album, so both use recordings.
 */
export function compareCollection(
  collection: Awaited<ReturnType<typeof collectRecordings>>,
  owned: PlaylistTrack[],
) {
  const keys = new Set(owned.map((track) => track.recordingKey));
  const isrcs = new Set(owned.flatMap((track) => (track.isrc ? [track.isrc] : [])));
  const uris = new Set(owned.map((track) => track.uri));
  const has = (track: PlaylistTrack) =>
    uris.has(track.uri) ||
    keys.has(track.recordingKey) ||
    Boolean(track.isrc && isrcs.has(track.isrc));
  return {
    have: collection.recordings.filter(has),
    missing: collection.recordings.filter((track) => !has(track)),
    releases: collection.albums.map(({ release, tracks }) => ({
      release,
      have: tracks.filter(has).length,
      total: tracks.length,
    })),
  };
}
