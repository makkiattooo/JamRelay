import { toolContext } from '../src/mcp/context.js';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { SpotifyClient } from '../src/spotify/client.js';

const auth = { accessToken: vi.fn(async () => 'access-token') };
const client = () => new SpotifyClient(auth as any);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function response(status: number, body: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(status === 204 ? null : body, {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  );
  return client().request('/test');
}
async function endpoint(method: string, path: string, status: number, body: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(status === 204 ? null : body, {
          status,
          headers: { 'content-type': 'text/plain', 'content-length': String(body.length) },
        }),
    ),
  );
  return client().request(path, { method });
}
describe('SpotifyClient successful response parsing', () => {
  it('returns null for 200 empty body', async () => expect(await response(200, '')).toBeNull());
  it('returns null for 200 whitespace body', async () =>
    expect(await response(200, '  \n\t')).toBeNull());
  it('parses valid JSON for 200', async () =>
    expect(await response(200, '{"ok":true}')).toEqual({ ok: true }));
  it('parses valid JSON for 201', async () =>
    expect(await response(201, '{"created":true}')).toEqual({ created: true }));
  it('returns null for 202 empty body', async () => expect(await response(202, '')).toBeNull());
  it('returns null for 204', async () => expect(await response(204, '')).toBeNull());
  it('accepts non-JSON success bodies for known player mutations', async () => {
    for (const [method, path] of [
      ['PUT', '/me/player/play'],
      ['PUT', '/me/player/pause'],
      ['POST', '/me/player/next'],
    ])
      await expect(endpoint(method, path, 200, 'OK')).resolves.toBeNull();
  });
  it('keeps strict invalid JSON handling for player reads', async () => {
    await expect(endpoint('GET', '/me/player', 200, 'not-json')).rejects.toMatchObject({
      code: 'invalid_json',
    });
  });
  it('keeps strict invalid JSON handling for playlist creation', async () => {
    await expect(endpoint('POST', '/me/playlists', 201, 'not-json')).rejects.toMatchObject({
      code: 'invalid_json',
    });
  });
  it('throws normalized invalid_json for non-empty invalid JSON', async () => {
    await expect(response(200, 'not-json')).rejects.toMatchObject({
      status: 200,
      code: 'invalid_json',
      message: 'Spotify returned invalid JSON.',
    });
  });
  it('preserves 403 with an empty body', async () => {
    await expect(response(403, '')).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
      message: 'Spotify API returned HTTP 403 with an empty response body.',
    });
  });
  it('preserves Spotify JSON error details', async () => {
    await expect(
      response(403, '{"error":{"status":403,"message":"Restricted","reason":"PREMIUM_REQUIRED"}}'),
    ).rejects.toMatchObject({ status: 403, code: 'PREMIUM_REQUIRED', message: 'Restricted' });
  });
  it('preserves 403 for a non-JSON body instead of reporting invalid_json', async () => {
    await expect(response(403, 'Forbidden')).rejects.toMatchObject({
      status: 403,
      code: 'http_403',
      message: 'Forbidden',
    });
  });
});

it('does not retry a provider write after its live MCP grant is revoked during token refresh', async () => {
  const access = {
    clientId: 'a',
    connectionIds: ['spotify-default'],
    permissions: ['playback.control'],
  };
  let revoked = false;
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('{}', { status: 401 }));
  const spotify = new SpotifyClient({
    accessToken: async (refresh: boolean) => {
      if (refresh) revoked = true;
      return 'test';
    },
  } as any);
  await toolContext.run(
    {
      requestId: 'retry-revocation',
      signal: new AbortController().signal,
      deadlineAt: Date.now() + 1000,
      operation: 'control_playback',
      mcpAccess: access,
      resolveAccess: async () => (revoked ? undefined : access),
    },
    async () => {
      await expect(spotify.request('/me/player/pause', { method: 'PUT' })).rejects.toThrow(
        'CLIENT_REVOKED',
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
});
