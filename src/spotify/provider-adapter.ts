import type { MusicCandidate } from '../music/normalize.js';
import type {
  CatalogAlbum,
  CatalogArtist,
  CatalogCapability,
  CatalogSearchResult,
  CatalogSearchType,
  HistoryCapability,
  IdentityCapability,
  LibraryCapability,
  PlaybackCapability,
  PlaylistReadCapability,
  PlaylistWriteCapability,
} from '../providers/capabilities.js';
import { ProviderApiError } from '../providers/errors.js';
import type { ProviderConnection } from '../providers/types.js';
import { chunks } from '../utils/chunks.js';
import { mapLimit } from '../utils/concurrency.js';
import { SpotifyAuth } from './auth.js';
import { SpotifyClient } from './client.js';
import type { ProviderHttpClient } from '../providers/http-client.js';
import { SpotifyApiError } from './errors.js';
import { parseSpotifyIdentifier } from './identifiers.js';

type SpotifyAdapterOptions = { connectionId?: string; displayName?: string };

const track = (value: any): MusicCandidate | null =>
  value?.id && value?.name
    ? {
        id: String(value.id),
        name: String(value.name),
        artists: (value.artists ?? []).map((artist: any) => ({
          id: artist.id,
          name: String(artist.name ?? ''),
        })),
        album: value.album
          ? {
              id: value.album.id,
              name: String(value.album.name ?? ''),
              release_date: value.album.release_date,
              type: value.album.album_type,
            }
          : undefined,
        metadata: {
          providerUri: value.uri,
          providerUrl: value.external_urls?.spotify,
          durationMs: value.duration_ms,
          explicit: value.explicit,
          isrc: value.external_ids?.isrc,
        },
      }
    : null;

/**
 * Playlist entries must stay reconstructable: URI, media type and the local flag
 * survive normalization so that rewrites can tell what they would lose.
 */
const playlistItem = (value: any) => {
  if (!value?.uri) return null;
  const base = value.id && value.name ? track(value) : null;
  return {
    ...(base ?? { id: value.id ?? null, name: value.name ?? '', artists: value.artists ?? [] }),
    uri: String(value.uri),
    type: value.type ?? String(value.uri).split(':')[1] ?? 'track',
    is_local: Boolean(value.is_local) || String(value.uri).startsWith('spotify:local:'),
    duration_ms: value.duration_ms,
    explicit: value.explicit,
    external_ids: value.external_ids,
  };
};

const artist = (value: any): CatalogArtist | null =>
  value?.id && value?.name
    ? {
        id: String(value.id),
        name: String(value.name),
        metadata: {
          providerUri: value.uri,
          providerUrl: value.external_urls?.spotify,
        },
      }
    : null;

const album = (value: any): CatalogAlbum | null =>
  value?.id && value?.name
    ? {
        id: String(value.id),
        name: String(value.name),
        artists: (value.artists ?? []).map((x: any) => ({ id: x.id, name: x.name })),
        type: value.album_type,
        group: value.album_group,
        releaseDate: value.release_date,
        totalTracks: value.total_tracks,
        ...(value.tracks?.items
          ? {
              tracks: {
                items: present<MusicCandidate>(value.tracks.items.map(track)),
                total: value.tracks.total,
              },
            }
          : {}),
        metadata: {
          providerUri: value.uri,
          providerUrl: value.external_urls?.spotify,
          label: value.label,
          upc: value.external_ids?.upc,
          imageUrl: value.images?.[0]?.url,
        },
      }
    : null;

const episode = (value: any) =>
  value?.id && value?.name
    ? {
        id: String(value.id),
        name: String(value.name),
        uri: value.uri,
        type: 'episode',
        metadata: {
          mediaType: 'episode',
          providerUri: value.uri,
          providerUrl: value.external_urls?.spotify,
          description: value.description,
          durationMs: value.duration_ms,
          releaseDate: value.release_date,
          explicit: value.explicit,
          show: value.show
            ? { id: value.show.id, name: value.show.name, uri: value.show.uri }
            : undefined,
        },
      }
    : null;

const playlist = (value: any) => ({
  id: value?.id,
  name: value?.name,
  description: value?.description,
  public: value?.public,
  collaborative: value?.collaborative,
  trackCount: value?.items?.total,
  metadata: {
    providerUri: value?.uri,
    providerUrl: value?.external_urls?.spotify,
    providerSnapshotId: value?.snapshot_id,
    owner: value?.owner?.display_name,
    ownerId: value?.owner?.id,
    imageUrl: value?.images?.[0]?.url,
  },
});

const catalogPlaylist = (value: any) =>
  value?.id && value?.name ? { ...playlist(value), id: value.id, name: value.name } : null;

const page = (value: any, map: (item: any) => unknown) => ({
  items: (value?.items ?? []).map(map),
  total: value?.total,
  limit: value?.limit,
  offset: value?.offset,
  next: value?.next,
});

const identity = (value: any) => ({
  id: value?.id,
  displayName: value?.display_name,
  country: value?.country,
  product: value?.product,
  metadata: { providerCountry: value?.country, providerProduct: value?.product },
});

const playbackItem = (value: any) => (value?.type === 'episode' ? episode(value) : track(value));
const device = (value: any) => ({
  id: value.id,
  name: value.name,
  type: value.type,
  isActive: Boolean(value.is_active),
  isRestricted: Boolean(value.is_restricted),
  volumePercent: value.volume_percent,
});
const playback = (value: any) => ({
  isPlaying: Boolean(value?.is_playing),
  progressMs: value?.progress_ms,
  device: value?.device ? device(value.device) : null,
  item: playbackItem(value?.item),
  repeatState: value?.repeat_state,
  shuffleState: value?.shuffle_state,
  context: value?.context ? { type: value.context.type, uri: value.context.uri } : undefined,
});
const range = (options: any = {}, max = 50, fallback = 20) =>
  'limit=' +
  Math.max(1, Math.min(max, Number(options.limit ?? fallback))) +
  '&offset=' +
  Math.max(0, Number(options.offset ?? 0));
const present = <T>(values: Array<T | null>) => values.filter((x): x is T => x !== null);

export class SpotifyProviderAdapter implements ProviderConnection {
  async isAuthorized() {
    return this.auth?.connected ? this.auth.connected() : true;
  }
  readonly summary;
  readonly identity: IdentityCapability;
  readonly catalog: CatalogCapability;
  readonly playlistRead: PlaylistReadCapability;
  readonly playlistWrite: PlaylistWriteCapability;
  readonly library: LibraryCapability;
  readonly playback: PlaybackCapability;
  readonly history: HistoryCapability;

  constructor(
    private readonly auth: SpotifyAuth,
    private readonly client: ProviderHttpClient = new SpotifyClient(auth),
    options: SpotifyAdapterOptions = {},
  ) {
    const connectionId = options.connectionId ?? 'spotify-default';
    this.summary = {
      connectionId,
      provider: 'spotify',
      displayName: options.displayName ?? 'Spotify',
      capabilities: {
        identity: true,
        catalog: true,
        playlistRead: true,
        playlistWrite: true,
        library: true,
        playback: true,
        history: true,
        playlistOperations: {
          create: true,
          add: true,
          remove: true,
          reorder: true,
          replace: true,
          update: true,
          positional: true,
        },
      },
      metadata: { provider: 'spotify' },
    };
    this.identity = {
      getCurrentUser: async () =>
        identity(await this.call('identity', () => this.client.request('/me'))),
    };
    this.catalog = {
      searchTracks: async (query, options = {}) =>
        (await this.search(query, ['track'], options)).track!.items,
      searchArtists: async (query, options = {}) =>
        (await this.search(query, ['artist'], options)).artist!.items,
      searchAlbums: async (query, options = {}) =>
        (await this.search(query, ['album'], options)).album!.items,
      search: (query, options) => this.search(query, options.types, options),
      getTracks: (ids) => this.batch('tracks', ids, 'track', 100, track),
      getAlbums: (ids) => this.batch('albums', ids, 'album', 20, album),
      getArtists: (ids) => this.batch('artists', ids, 'artist', 50, artist),
      getAlbumTracks: async (id, options) => {
        const albumId = parseSpotifyIdentifier(id, 'album').id;
        const result: any = await this.call('catalog', () =>
          this.client.request(`/albums/${albumId}/tracks?${range(options)}`),
        );
        const value = page(result, track);
        return { ...value, items: present(value.items) as MusicCandidate[] };
      },
      getArtistAlbums: async (id, options) => {
        const artistId = parseSpotifyIdentifier(id, 'artist').id;
        const result: any = await this.call('catalog', () =>
          this.client.request(
            `/artists/${artistId}/albums?include_groups=${options.groups.join('%2C')}&${range(options, 10, 10)}`,
          ),
        );
        const value = page(result, album);
        return { ...value, items: present(value.items) as CatalogAlbum[] };
      },
      getTrack: async (id) =>
        track(
          await this.call('catalog', () =>
            this.client.request('/tracks/' + parseSpotifyIdentifier(id, 'track').id),
          ),
        ),
      getArtist: async (id) =>
        artist(
          await this.call('catalog', () =>
            this.client.request('/artists/' + parseSpotifyIdentifier(id, 'artist').id),
          ),
        ),
      getTopTracks: async (options = {}) => {
        const result = await this.call('catalog', () =>
          this.client.request(
            '/me/top/tracks?' +
              new URLSearchParams({
                time_range: String(options.time_range ?? 'medium_term'),
                limit: String(Math.min(50, Number(options.limit ?? 20))),
                offset: String(Number(options.offset ?? 0)),
              }),
          ),
        );
        return page(result, track);
      },
      getTopArtists: async (options = {}) => {
        const result = await this.call('catalog', () =>
          this.client.request(
            '/me/top/artists?' +
              new URLSearchParams({
                time_range: String(options.time_range ?? 'medium_term'),
                limit: String(Math.min(50, Number(options.limit ?? 20))),
                offset: String(Number(options.offset ?? 0)),
              }),
          ),
        );
        return page(result, artist);
      },
    };
    this.playlistRead = {
      listPlaylists: async (options = {}) =>
        page(
          await this.call('playlistRead', () =>
            this.client.request(
              '/me/playlists?limit=' +
                Math.min(50, Number(options.limit ?? 20)) +
                '&offset=' +
                Number(options.offset ?? 0),
            ),
          ),
          playlist,
        ),
      getPlaylist: async (id) =>
        playlist(
          await this.call('playlistRead', () =>
            this.client.request('/playlists/' + parseSpotifyIdentifier(id, 'playlist').id),
          ),
        ),
      getPlaylistTracks: async (id, options = {}) => {
        const result: any = await this.call('playlistRead', () =>
          this.client.request(
            '/playlists/' +
              parseSpotifyIdentifier(id, 'playlist').id +
              '/items?limit=' +
              Math.min(50, Number(options.limit ?? 20)) +
              '&offset=' +
              Number(options.offset ?? 0),
          ),
        );
        return page(result, (item) => ({
          addedAt: item?.added_at,
          item: playlistItem(item?.item),
        }));
      },
    };
    this.playlistWrite = {
      createPlaylist: async (input: any) => {
        if (input?.collaborative && input?.public)
          throw new Error('A Spotify playlist cannot be both public and collaborative');
        return playlist(
          await this.call('playlistWrite', () =>
            this.client.json('/me/playlists', {
              name: input.name,
              description: input.description ?? '',
              public: input.public ?? false,
              collaborative: input.collaborative ?? false,
            }),
          ),
        );
      },
      addTracks: async (playlistId, trackIds, options = {}) => {
        const id = parseSpotifyIdentifier(playlistId, 'playlist').id;
        let position = options.position;
        let snapshot: string | undefined;
        for (const part of chunks(
          trackIds.map((value) => parseSpotifyIdentifier(value, 'track').uri),
        )) {
          const result: any = await this.call('playlistWrite', () =>
            this.client.json('/playlists/' + id + '/items', {
              uris: part,
              ...(position === undefined ? {} : { position }),
            }),
          );
          if (position !== undefined) position += part.length;
          snapshot = result?.snapshot_id ?? snapshot;
        }
        return { ok: true, added: trackIds.length, snapshot_id: snapshot };
      },
      removeTracks: async (playlistId, trackIds, options = {}) => {
        const id = parseSpotifyIdentifier(playlistId, 'playlist').id;
        const uris = [
          ...new Set(trackIds.map((value) => parseSpotifyIdentifier(value, 'track').uri)),
        ];
        let result: unknown;
        // Spotify removes every occurrence of a URI and takes at most 100 per request.
        for (const part of chunks(uris))
          result = await this.call('playlistWrite', () =>
            this.client.request('/playlists/' + id + '/items', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ items: part.map((uri) => ({ uri })), ...options }),
            }),
          );
        return { ok: true, removed: trackIds.length, metadata: result };
      },
      reorderTracks: (playlistId, input) =>
        this.call('playlistWrite', () =>
          this.client.json(
            '/playlists/' + parseSpotifyIdentifier(playlistId, 'playlist').id + '/items',
            input,
            'PUT',
          ),
        ),
      replaceTracks: async (playlistId, trackIds) => {
        const id = parseSpotifyIdentifier(playlistId, 'playlist').id,
          uris = trackIds.map((value) => parseSpotifyIdentifier(value, 'track').uri);
        for (const [index, part] of chunks(uris).entries())
          await this.call('playlistWrite', () =>
            this.client.json(
              '/playlists/' + id + '/items',
              { uris: part },
              index === 0 ? 'PUT' : 'POST',
            ),
          );
        if (!uris.length)
          await this.call('playlistWrite', () =>
            this.client.json('/playlists/' + id + '/items', { uris }, 'PUT'),
          );
        return { ok: true, replaced: trackIds.length };
      },
      updatePlaylist: (playlistId, input) =>
        this.call('playlistWrite', () =>
          this.client.json(
            '/playlists/' + parseSpotifyIdentifier(playlistId, 'playlist').id,
            input,
            'PUT',
          ),
        ),
      setCover: (playlistId, jpegBase64) =>
        this.call('playlistWrite', () =>
          this.client.request(
            '/playlists/' + parseSpotifyIdentifier(playlistId, 'playlist').id + '/images',
            { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: jpegBase64 },
          ),
        ),
    };
    this.library = {
      listSavedTracks: async (options = {}) =>
        page(
          await this.call('library', () =>
            this.client.request(
              '/me/tracks?limit=' +
                Math.min(50, Number(options.limit ?? 20)) +
                '&offset=' +
                Number(options.offset ?? 0),
            ),
          ),
          (item) => ({ addedAt: item?.added_at, track: track(item?.track) }),
        ),
      checkSavedTracks: (ids) =>
        this.contains(ids.map((x) => parseSpotifyIdentifier(x, 'track').uri)),
      saveTracks: (ids) =>
        this.changeLibrary(
          'PUT',
          ids.map((x) => parseSpotifyIdentifier(x, 'track').uri),
        ),
      removeTracks: (ids) =>
        this.changeLibrary(
          'DELETE',
          ids.map((x) => parseSpotifyIdentifier(x, 'track').uri),
        ),
      containsItems: (uris) => this.contains(uris),
      saveItems: (uris) => this.changeLibrary('PUT', uris),
      removeItems: (uris) => this.changeLibrary('DELETE', uris),
      listSavedAlbums: async (options = {}) =>
        page(
          await this.call('library', () => this.client.request('/me/albums?' + range(options))),
          (item) => ({ addedAt: item?.added_at, album: album(item?.album) }),
        ),
      listFollowedArtists: async (options = {}) => {
        const result: any = await this.call('library', () =>
          this.client.request(
            '/me/following?type=artist&limit=' +
              Math.min(50, options.limit ?? 50) +
              (options.after ? '&after=' + encodeURIComponent(options.after) : ''),
          ),
        );
        return {
          items: present((result?.artists?.items ?? []).map(artist)) as CatalogArtist[],
          total: result?.artists?.total,
          next: result?.artists?.cursors?.after ?? null,
        };
      },
    };
    this.playback = {
      getCurrentlyPlaying: async () => {
        const value: any = await this.call('playback', () =>
          this.client.request('/me/player/currently-playing'),
        );
        return value
          ? {
              playing: Boolean(value.is_playing),
              progressMs: value.progress_ms,
              item: playbackItem(value.item),
              itemType: value.currently_playing_type,
              context: value.context
                ? { type: value.context.type, uri: value.context.uri }
                : undefined,
            }
          : { playing: false, item: null };
      },
      getPlaybackState: async () =>
        playback(await this.call('playback', () => this.client.request('/me/player'))),
      getDevices: async () => {
        const result: any = await this.call('playback', () =>
          this.client.request('/me/player/devices'),
        );
        return (result?.devices ?? []).map(device);
      },
      getQueue: async () => {
        const result: any = await this.call('playback', () =>
          this.client.request('/me/player/queue'),
        );
        return {
          current: playbackItem(result?.currently_playing),
          items: (result?.queue ?? []).map(playbackItem).filter(Boolean),
        };
      },
      addToQueue: (uri, deviceId) =>
        this.call('playback', () =>
          this.client.request(
            '/me/player/queue?' +
              new URLSearchParams({ uri, ...(deviceId ? { device_id: deviceId } : {}) }),
            { method: 'POST' },
          ),
        ),
      controlPlayback: (action, input: any = {}) => {
        const { device_id: deviceId, play, ...body } = input;
        const send = (method: string, path: string, query: Record<string, unknown> = {}) => {
          const params = new URLSearchParams();
          for (const [key, value] of Object.entries({ ...query, device_id: deviceId }))
            if (value !== undefined) params.set(key, String(value));
          const suffix = params.size ? '?' + params : '';
          return this.call('playback', () =>
            action === 'play'
              ? this.client.json('/me/player/play' + suffix, body, 'PUT')
              : this.client.request('/me/player' + path + suffix, { method }),
          );
        };
        switch (action) {
          case 'play':
            return send('PUT', '/play');
          case 'pause':
            return send('PUT', '/pause');
          case 'next':
            return send('POST', '/next');
          case 'previous':
            return send('POST', '/previous');
          case 'seek':
            return send('PUT', '/seek', { position_ms: input.position_ms });
          case 'volume':
            return send('PUT', '/volume', { volume_percent: input.volume_percent });
          case 'shuffle':
            return send('PUT', '/shuffle', { state: input.shuffle });
          case 'repeat':
            return send('PUT', '/repeat', { state: input.repeat });
          case 'transfer':
            return this.call('playback', () =>
              this.client.json(
                '/me/player',
                { device_ids: [deviceId], ...(play === undefined ? {} : { play }) },
                'PUT',
              ),
            );
        }
      },
    };
    this.history = {
      getRecentlyPlayed: async (options = {}) => {
        const params = new URLSearchParams({
          limit: String(Math.max(1, Math.min(50, Number(options.limit ?? 20)))),
        });
        if (options.after !== undefined) params.set('after', String(options.after));
        else if (options.before !== undefined) params.set('before', String(options.before));
        const result: any = await this.call('history', () =>
          this.client.request('/me/player/recently-played?' + params),
        );
        return {
          ...page(result, (item) => ({
            playedAt: item?.played_at,
            contextUri: item?.context?.uri,
            track: track(item?.track),
          })),
          cursors: result?.cursors ?? null,
        };
      },
    };
  }

  /** Search returns at most 10 results per type and request; larger pages are assembled. */
  private async search(
    query: string,
    types: CatalogSearchType[],
    options: { limit?: unknown; offset?: unknown; bestMatch?: boolean } = {},
  ): Promise<CatalogSearchResult> {
    const params = new URLSearchParams({
      q: query.slice(0, 250),
      type: types.join(','),
      limit: String(Math.max(1, Math.min(50, Number(options.limit ?? 20)))),
      offset: String(Math.max(0, Number(options.offset ?? 0))),
      ...(options.bestMatch ? { best_match: 'true' } : {}),
    });
    const result: any = await this.call('catalog', () => this.client.request('/search?' + params));
    const map = { track, album, artist, playlist: catalogPlaylist };
    const pages = Object.fromEntries(
      types.map((type) => {
        const value = page(result?.[type + 's'], map[type] as (item: any) => unknown);
        return [type, { ...value, items: present(value.items) }];
      }),
    ) as CatalogSearchResult;
    const best = result?.best_match?.items?.[0];
    const shaped = best && map[best.type as CatalogSearchType]?.(best);
    return shaped ? { ...pages, best: { type: best.type, item: shaped } } : pages;
  }

  /** The batch endpoints came back for Personal apps in December 2026; older grants may lack them. */
  private batchUnavailable = new Set<string>();
  private async batch<T>(
    path: 'tracks' | 'albums' | 'artists',
    values: string[],
    type: 'track' | 'album' | 'artist',
    size: number,
    map: (value: any) => T | null,
  ): Promise<Array<T | null>> {
    const ids = values.map((value) => parseSpotifyIdentifier(value, type).id);
    const one = async (id: string) => {
      try {
        return map(await this.call('catalog', () => this.client.request(`/${path}/${id}`)));
      } catch (error) {
        if (error instanceof ProviderApiError && [400, 404].includes(error.status)) return null;
        throw error;
      }
    };
    const out: Array<T | null> = [];
    for (const part of chunks(ids, size)) {
      if (part.length > 1 && !this.batchUnavailable.has(path)) {
        try {
          const result: any = await this.call('catalog', () =>
            this.client.request(`/${path}?ids=${part.join('%2C')}`),
          );
          out.push(...part.map((_, index) => map(result?.[path]?.[index])));
          continue;
        } catch (error) {
          if (!(error instanceof ProviderApiError && [400, 403, 404, 410].includes(error.status)))
            throw error;
          if (error.status !== 400) this.batchUnavailable.add(path);
        }
      }
      out.push(...(await mapLimit(part, { concurrency: 6 }, one)));
    }
    return out;
  }

  private async contains(uris: string[]): Promise<boolean[]> {
    const out: boolean[] = [];
    for (const part of chunks(uris, 40))
      out.push(
        ...((await this.call('library', () =>
          this.client.request<boolean[]>(
            '/me/library/contains?uris=' + encodeURIComponent(part.join(',')),
          ),
        )) ?? part.map(() => false)),
      );
    return out;
  }

  private async changeLibrary(method: 'PUT' | 'DELETE', uris: string[]) {
    for (const part of chunks(uris, 40))
      await this.call('library', () =>
        this.client.request('/me/library?uris=' + encodeURIComponent(part.join(',')), { method }),
      );
    return { ok: true, changed: uris.length };
  }

  private async call<T>(capability: string, operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof SpotifyApiError)
        throw new ProviderApiError(
          error.status,
          error.message,
          'spotify',
          this.summary.connectionId,
          {
            retryAfter: error.retryAfter,
            scope: error.scope,
            capability,
            providerCode: error.code,
            cause: error,
          },
        );
      if (error instanceof ProviderApiError) throw error;
      throw error;
    }
  }
}
