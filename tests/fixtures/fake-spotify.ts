import { SpotifyProviderAdapter } from '../../src/spotify/provider-adapter.js';
import { ProviderRegistry } from '../../src/providers/registry.js';

/**
 * Stateful in-memory Spotify Web API. Tools are exercised through the real
 * provider adapter, so tests see the same data shapes production does.
 */
export type Entry = {
  uri: string;
  type: 'track' | 'episode';
  local?: boolean;
  name: string;
  artist: string;
};

export const uriOf = (index: number) => `spotify:track:${`t${index}`.padEnd(22, 'x')}`;
export const trackEntry = (index: number): Entry => ({
  uri: uriOf(index),
  type: 'track',
  name: `Song ${index}`,
  artist: `Artist ${index % 7}`,
});

export function fakeSpotify() {
  const playlists = new Map<string, Entry[]>();
  const revisions = new Map<string, number>();
  const writes: string[] = [];
  /** Return true to make a write fail with a provider error. */
  const faults: { write?: (method: string, call: number) => boolean } = {};
  const known = new Map<string, Entry>();
  let writeCalls = 0;

  const object = (entry: Entry) => {
    const id = entry.uri.split(':')[2];
    return {
      id: entry.local ? null : id,
      uri: entry.uri,
      type: entry.type,
      is_local: Boolean(entry.local),
      name: entry.name,
      artists: [{ id: entry.artist.replace(/ /g, ''), name: entry.artist }],
      album: { id: `al${id}`, name: `Album ${id}` },
      duration_ms: 200_000,
      explicit: false,
    };
  };
  const set = (playlistId: string, entries: Entry[]) => {
    for (const entry of entries) known.set(entry.uri, entry);
    playlists.set(playlistId, [...entries]);
    revisions.set(playlistId, (revisions.get(playlistId) ?? 0) + 1);
  };
  const byUri = (uri: string): Entry =>
    known.get(uri) ?? { uri, type: 'track', name: uri, artist: 'Unknown' };

  const request = async (path: string, init: RequestInit = {}): Promise<any> => {
    const url = new URL('https://fake' + path);
    const method = (init.method ?? 'GET').toUpperCase();
    const items = /^\/playlists\/([^/]+)\/items$/.exec(url.pathname);
    if (items) {
      const playlistId = items[1]!;
      const list = playlists.get(playlistId) ?? [];
      if (method === 'GET') {
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 20);
        return {
          items: list.slice(offset, offset + limit).map((entry) => ({ item: object(entry) })),
          total: list.length,
          limit,
          offset,
          next:
            offset + limit < list.length
              ? `https://fake/playlists/${playlistId}/items?offset=${offset + limit}&limit=${limit}`
              : null,
        };
      }
      const body = JSON.parse(String(init.body ?? '{}')) as { uris?: string[] };
      writes.push(`${method} ${body.uris?.length ?? 0}`);
      if (faults.write?.(method, ++writeCalls))
        throw Object.assign(new Error('provider failure'), { status: 500 });
      if ((body.uris?.length ?? 0) > 100) throw new Error('more than 100 uris in one request');
      const next = (body.uris ?? []).map(byUri);
      set(playlistId, method === 'PUT' ? next : [...list, ...next]);
      return { snapshot_id: `rev${revisions.get(playlistId)}` };
    }
    const meta = /^\/playlists\/([^/]+)$/.exec(url.pathname);
    if (meta) {
      const playlistId = meta[1]!;
      return {
        id: playlistId,
        name: 'Fixture',
        snapshot_id: `rev${revisions.get(playlistId) ?? 0}`,
        items: { total: playlists.get(playlistId)?.length ?? 0 },
      };
    }
    throw new Error(`fake Spotify has no route for ${method} ${url.pathname}`);
  };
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
    faults,
    set,
    uris: (playlistId: string) => (playlists.get(playlistId) ?? []).map((entry) => entry.uri),
  };
}
