import { SpotifyApiError } from '../../src/spotify/errors.js';
import { SpotifyProviderAdapter } from '../../src/spotify/provider-adapter.js';
import { ProviderRegistry } from '../../src/providers/registry.js';

/**
 * Stateful in-memory Spotify Web API. Tools are exercised through the real
 * provider adapter, so tests see the same data shapes production does.
 * Requests over the documented limits fail, as they do at Spotify.
 */
export type Entry = {
  uri: string;
  type: 'track' | 'episode';
  local?: boolean;
  name: string;
  artist: string;
  /** Further credited artists. */
  with?: string[];
  album?: string;
  albumId?: string;
  albumType?: string;
  released?: string;
  ms?: number;
  isrc?: string;
  explicit?: boolean;
  addedAt?: string;
};
export type Release = {
  id: string;
  name: string;
  artist: string;
  type: 'album' | 'single' | 'compilation';
  group?: 'album' | 'single' | 'compilation' | 'appears_on';
  released: string;
  tracks: Entry[];
};

export const pad = (value: string) =>
  value
    .replace(/[^A-Za-z0-9]/g, '')
    .padEnd(22, 'x')
    .slice(0, 22);
export const uriOf = (index: number) => `spotify:track:${pad(`t${index}`)}`;
export const trackEntry = (index: number, extra: Partial<Entry> = {}): Entry => ({
  uri: uriOf(index),
  type: 'track',
  name: `Song ${index}`,
  artist: `Artist ${index % 7}`,
  ...extra,
});
/** A track named after its title and artist, so tests read like music. */
export const song = (name: string, artist: string, extra: Partial<Entry> = {}): Entry => ({
  uri: `spotify:track:${pad(`${name}${artist}${extra.album ?? ''}`)}`,
  type: 'track',
  name,
  artist,
  ...extra,
});
export const artistId = (name: string) => pad(`artist${name}`);

export function fakeSpotify() {
  const playlists = new Map<string, Entry[]>();
  const details = new Map<string, Record<string, unknown>>();
  const revisions = new Map<string, number>();
  const known = new Map<string, Entry>();
  const releases = new Map<string, Release>();
  const writes: string[] = [];
  const requests: string[] = [];
  const library = new Set<string>();
  const savedTracks: Entry[] = [];
  const savedAlbums: string[] = [];
  const followed: string[] = [];
  const top = { tracks: [] as Entry[], artists: [] as string[] };
  const plays: Array<{ entry: Entry; at: number }> = [];
  const player: {
    state: Record<string, unknown> | null;
    queue: Entry[];
    commands: Array<{ method: string; path: string; body?: any }>;
  } = { state: null, queue: [], commands: [] };
  /** Return true to make a write fail with a provider error. */
  const faults: {
    write?: (method: string, call: number) => boolean;
    request?: (method: string, path: string) => Error | undefined;
  } = {};
  let writeCalls = 0;
  let created = 0;

  const object = (entry: Entry) => {
    const id = entry.uri.split(':')[2];
    return {
      id: entry.local ? null : id,
      uri: entry.uri,
      type: entry.type,
      is_local: Boolean(entry.local),
      name: entry.name,
      artists: [entry.artist, ...(entry.with ?? [])].map((name) => ({ id: artistId(name), name })),
      album: {
        id: entry.albumId ?? pad(`al${entry.album ? entry.album + entry.artist : id}`),
        name: entry.album ?? `Album ${id}`,
        album_type: entry.albumType ?? 'album',
        release_date: entry.released,
      },
      duration_ms: entry.ms ?? 200_000,
      explicit: entry.explicit ?? false,
      ...(entry.isrc ? { external_ids: { isrc: entry.isrc } } : {}),
    };
  };
  const artist = (name: string) => ({
    id: artistId(name),
    uri: `spotify:artist:${artistId(name)}`,
    type: 'artist',
    name,
  });
  const albumOf = (release: Release, full = false) => ({
    id: release.id,
    uri: `spotify:album:${release.id}`,
    type: 'album',
    name: release.name,
    album_type: release.type,
    album_group: release.group ?? release.type,
    release_date: release.released,
    total_tracks: release.tracks.length,
    artists: [artist(release.artist)],
    images: [{ url: `https://i.scdn.co/image/${release.id}` }],
    ...(full
      ? {
          tracks: {
            items: release.tracks.slice(0, 50).map((entry) => {
              const { album: _, external_ids: __, ...rest } = object(entry);
              return rest;
            }),
            total: release.tracks.length,
          },
        }
      : {}),
  });
  const set = (playlistId: string, entries: Entry[]) => {
    for (const entry of entries) known.set(entry.uri, entry);
    playlists.set(playlistId, [...entries]);
    revisions.set(playlistId, (revisions.get(playlistId) ?? 0) + 1);
  };
  const byUri = (uri: string): Entry =>
    known.get(uri) ?? { uri, type: 'track', name: uri, artist: 'Unknown' };
  const addRelease = (input: Omit<Release, 'id'> & { id?: string }) => {
    const id = input.id ?? pad(`al${input.name}${input.released}${input.type}`);
    const tracks = input.tracks.map((entry) => ({
      ...entry,
      album: input.name,
      albumId: id,
      albumType: input.type,
      released: input.released,
    }));
    const release = { ...input, id, tracks };
    releases.set(id, release);
    for (const entry of tracks) known.set(entry.uri, entry);
    return release;
  };
  const meta = (playlistId: string) => ({
    id: playlistId,
    uri: `spotify:playlist:${playlistId}`,
    name: 'Fixture',
    public: false,
    collaborative: false,
    owner: { id: 'me', display_name: 'Me' },
    ...details.get(playlistId),
    snapshot_id: `rev${revisions.get(playlistId) ?? 0}`,
    items: { total: playlists.get(playlistId)?.length ?? 0 },
  });
  const missing = () => new SpotifyApiError(404, 'not_found', 'Resource not found');

  const request = async (path: string, init: RequestInit = {}): Promise<any> => {
    const url = new URL('https://fake' + path);
    const method = (init.method ?? 'GET').toUpperCase();
    const query = url.searchParams;
    requests.push(`${method} ${path}`);
    const fault = faults.request?.(method, path);
    if (fault) throw fault;
    const paged = <T>(list: T[], map: (item: T) => unknown, max = 50) => {
      const offset = Number(query.get('offset') ?? 0);
      const limit = Number(query.get('limit') ?? 20);
      if (limit > max) throw new SpotifyApiError(400, 'invalid_limit', 'Invalid limit');
      return {
        items: list.slice(offset, offset + limit).map(map),
        total: list.length,
        limit,
        offset,
        next:
          offset + limit < list.length
            ? `https://fake${url.pathname}?offset=${offset + limit}&limit=${limit}`
            : null,
      };
    };
    const json = () => JSON.parse(String(init.body ?? '{}'));
    const several = <T>(max: number, read: (id: string) => T | null) => {
      const ids = (query.get('ids') ?? '').split(',');
      if (ids.length > max) throw new SpotifyApiError(400, 'invalid_ids', 'Too many ids');
      return ids.map(read);
    };
    const trackById = (id: string) => {
      const uri = `spotify:track:${id}`;
      const entry =
        known.get(uri) ?? [...savedTracks, ...top.tracks].find((track) => track.uri === uri);
      return entry ? object(entry) : null;
    };
    const artistNames = () =>
      new Set([...known.values()].flatMap((entry) => [entry.artist, ...(entry.with ?? [])]));
    const artistById = (id: string) => {
      const name = [...artistNames(), ...followed, ...top.artists].find((x) => artistId(x) === id);
      return name ? artist(name) : null;
    };
    const one = <T>(value: T | null) => {
      if (!value) throw missing();
      return value;
    };

    const items = /^\/playlists\/([^/]+)\/items$/.exec(url.pathname);
    if (items) {
      const playlistId = items[1]!;
      const list = playlists.get(playlistId);
      if (!list) throw missing();
      if (method === 'GET')
        return paged(
          list,
          (entry) => ({ added_at: entry.addedAt ?? '2024-01-01T00:00:00Z', item: object(entry) }),
          100,
        );
      const body = json() as {
        uris?: string[];
        position?: number;
        items?: Array<{ uri: string }>;
        range_start?: number;
        range_length?: number;
        insert_before?: number;
      };
      const size = body.uris?.length ?? body.items?.length ?? 0;
      writes.push(`${method} ${size}`);
      if (faults.write?.(method, ++writeCalls))
        throw Object.assign(new Error('provider failure'), { status: 500 });
      if (size > 100) throw new Error('more than 100 uris in one request');
      if (method === 'DELETE') {
        const gone = new Set(body.items!.map((item) => item.uri));
        set(
          playlistId,
          list.filter((entry) => !gone.has(entry.uri)),
        );
      } else if (method === 'PUT' && body.range_start !== undefined) {
        const next = [...list];
        const length = body.range_length ?? 1;
        const moved = next.splice(body.range_start, length);
        const to =
          body.insert_before! > body.range_start
            ? body.insert_before! - length
            : body.insert_before!;
        next.splice(to, 0, ...moved);
        set(playlistId, next);
      } else {
        const next = body.uris!.map(byUri);
        const at = body.position ?? list.length;
        set(
          playlistId,
          method === 'PUT' ? next : [...list.slice(0, at), ...next, ...list.slice(at)],
        );
      }
      return { snapshot_id: `rev${revisions.get(playlistId)}` };
    }
    const images = /^\/playlists\/([^/]+)\/images$/.exec(url.pathname);
    if (images) {
      details.set(images[1]!, { ...details.get(images[1]!), cover: String(init.body) });
      return null;
    }
    const playlist = /^\/playlists\/([^/]+)$/.exec(url.pathname);
    if (playlist) {
      const playlistId = playlist[1]!;
      if (!playlists.has(playlistId)) throw missing();
      if (method === 'PUT') {
        details.set(playlistId, { ...details.get(playlistId), ...json() });
        return null;
      }
      return meta(playlistId);
    }
    if (url.pathname === '/me/playlists') {
      if (method === 'GET') return paged([...playlists.keys()], meta);
      const playlistId = pad(`created${++created}`);
      writes.push('CREATE');
      details.set(playlistId, json());
      set(playlistId, []);
      return meta(playlistId);
    }
    if (url.pathname === '/me') return { id: 'me', display_name: 'Me' };
    if (url.pathname === '/me/top/tracks') return paged(top.tracks, object);
    if (url.pathname === '/me/top/artists') return paged(top.artists, artist);
    if (url.pathname === '/me/tracks')
      return paged(savedTracks, (entry) => ({
        added_at: entry.addedAt ?? '2024-01-01T00:00:00Z',
        track: object(entry),
      }));
    if (url.pathname === '/me/albums')
      return paged(savedAlbums, (id) => ({
        added_at: '2024-01-01T00:00:00Z',
        album: albumOf(releases.get(id)!, true),
      }));
    if (url.pathname === '/me/following') {
      const after = query.get('after');
      const start = after ? followed.findIndex((name) => artistId(name) === after) + 1 : 0;
      const limit = Number(query.get('limit'));
      const part = followed.slice(start, start + limit);
      return {
        artists: {
          items: part.map(artist),
          total: followed.length,
          cursors: {
            after: start + limit < followed.length ? artistId(part.at(-1)!) : null,
          },
        },
      };
    }
    if (url.pathname === '/me/library' || url.pathname === '/me/library/contains') {
      const uris = (query.get('uris') ?? '').split(',');
      if (uris.length > 40) throw new SpotifyApiError(400, 'invalid_uris', 'Too many uris');
      if (method === 'GET') return uris.map((uri) => library.has(uri));
      writes.push(`${method} library ${uris.length}`);
      for (const uri of uris) {
        if (method === 'PUT') library.add(uri);
        else library.delete(uri);
      }
      return null;
    }
    if (url.pathname === '/search') {
      if (Number(query.get('limit')) > 10)
        throw new SpotifyApiError(400, 'invalid_limit', 'Invalid limit');
      return search(query, paged, artistNames());
    }
    if (url.pathname === '/tracks') return { tracks: several(100, trackById) };
    if (url.pathname === '/artists') return { artists: several(50, artistById) };
    if (url.pathname === '/albums')
      return {
        albums: several(20, (id) => (releases.has(id) ? albumOf(releases.get(id)!, true) : null)),
      };
    const [, kind, id, part] = url.pathname.split('/');
    if (kind === 'tracks') return one(trackById(id!));
    if (kind === 'artists' && !part) return one(artistById(id!));
    if (kind === 'albums' && !part) {
      if (!releases.has(id!)) throw missing();
      return albumOf(releases.get(id!)!, true);
    }
    if (kind === 'albums' && part === 'tracks') return paged(releases.get(id!)!.tracks, object);
    if (kind === 'artists' && part === 'albums') {
      const groups = query.get('include_groups')!.split(',');
      return paged(
        [...releases.values()].filter((release) => {
          const own = artistId(release.artist) === id;
          const group = release.group ?? release.type;
          const featured = release.tracks.some((x) =>
            x.with?.some((name) => artistId(name) === id),
          );
          return own ? groups.includes(group) : featured && groups.includes('appears_on');
        }),
        (release) => ({
          ...albumOf(release),
          ...(artistId(release.artist) === id ? {} : { album_group: 'appears_on' }),
        }),
        10,
      );
    }
    if (url.pathname === '/me/player/recently-played') {
      const after = Number(query.get('after') ?? 0);
      const before = Number(query.get('before') ?? Number.MAX_SAFE_INTEGER);
      const list = plays
        .filter((play) => play.at > after && play.at < before)
        .sort((a, b) => b.at - a.at)
        .slice(0, Number(query.get('limit')));
      return {
        items: list.map(({ entry, at }) => ({
          played_at: new Date(at).toISOString(),
          track: object(entry),
        })),
        cursors: list.length
          ? { after: String(list[0]!.at), before: String(list.at(-1)!.at) }
          : null,
      };
    }
    if (url.pathname.startsWith('/me/player')) {
      if (method === 'GET') {
        if (url.pathname.endsWith('/queue'))
          return { currently_playing: player.state?.item ?? null, queue: player.queue.map(object) };
        if (url.pathname.endsWith('/devices'))
          return { devices: [{ id: 'dev1', name: 'Speaker', type: 'Speaker', is_active: true }] };
        return player.state;
      }
      player.commands.push({ method, path, ...(init.body ? { body: json() } : {}) });
      if (url.pathname.endsWith('/queue')) player.queue.push(byUri(query.get('uri')!));
      return null;
    }
    throw new Error(`fake Spotify has no route for ${method} ${url.pathname}`);
  };

  function search(
    query: URLSearchParams,
    paged: <T>(list: T[], map: (item: T) => unknown, max?: number) => unknown,
    artists: Set<string>,
  ) {
    const fold = (value: string) =>
      value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('"', '');
    const filters: Record<string, string> = {};
    const free = (query.get('q') ?? '')
      .replace(/(\w+):("[^"]*"|\S+)/g, (_all, key: string, value: string) => {
        filters[key] = fold(value);
        return ' ';
      })
      .trim();
    const words = fold(free)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    const hit = (text: string) => words.every((word) => fold(text).includes(word));
    const tracks = [...known.values()].filter(
      (entry) =>
        entry.type === 'track' &&
        !entry.local &&
        hit(`${entry.name} ${entry.artist} ${entry.album ?? ''}`) &&
        (!filters.isrc || fold(entry.isrc ?? '') === filters.isrc) &&
        (!filters.track || fold(entry.name).includes(filters.track)) &&
        (!filters.artist || fold(entry.artist).includes(filters.artist)) &&
        (!filters.album || fold(entry.album ?? '').includes(filters.album)),
    );
    const albums = [...releases.values()].filter(
      (release) =>
        hit(`${release.name} ${release.artist}`) &&
        (!filters.artist || fold(release.artist).includes(filters.artist)),
    );
    const result: Record<string, unknown> = {};
    for (const type of (query.get('type') ?? 'track').split(','))
      result[`${type}s`] =
        type === 'track'
          ? paged(tracks, object, 10)
          : type === 'album'
            ? paged(albums, (release) => albumOf(release), 10)
            : type === 'artist'
              ? paged([...artists].filter(hit), artist, 10)
              : paged([], (x) => x, 10);
    if (query.get('best_match') && tracks[0]) result.best_match = { items: [object(tracks[0])] };
    return result;
  }

  const client = {
    request,
    json: (path: string, body: unknown, method = 'POST') =>
      request(path, { method, body: JSON.stringify(body) }),
  };
  const registry = new ProviderRegistry();
  registry.register(new SpotifyProviderAdapter({ connected: async () => true } as any, client));
  return {
    client,
    registry,
    writes,
    requests,
    faults,
    set,
    addRelease,
    library,
    savedTracks,
    savedAlbums,
    followed,
    top,
    plays,
    player,
    object,
    learn: (...entries: Entry[]) => entries.forEach((entry) => known.set(entry.uri, entry)),
    details: (playlistId: string) => details.get(playlistId),
    playlistIds: () => [...playlists.keys()],
    entries: (playlistId: string) => playlists.get(playlistId) ?? [],
    uris: (playlistId: string) => (playlists.get(playlistId) ?? []).map((entry) => entry.uri),
    names: (playlistId: string) => (playlists.get(playlistId) ?? []).map((entry) => entry.name),
  };
}
