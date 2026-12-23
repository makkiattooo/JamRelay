import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { getConfig, trustProxySetting } from '../src/config.js';
import { closeDatabase, initializeDatabase } from '../src/db/database.js';
import { toApiError } from '../src/http/errors.js';
import { createApp } from '../src/index.js';
import { McpOAuthStore } from '../src/mcp/oauth.js';
import { sanitizeProviderText } from '../src/mcp/untrusted.js';
import { scoreTrack } from '../src/music/normalize.js';
import { EncryptedCredentialStore } from '../src/providers/credential-store.js';
import { fakeSpotify, trackEntry } from './fixtures/fake-spotify.js';

let cleanup: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const step of cleanup.reverse()) await step();
  cleanup = [];
});

async function server(extra: Record<string, string> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'jamrelay-hardening-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  initializeDatabase({ dataDir: directory });
  cleanup.push(closeDatabase);
  const cfg = getConfig({
    PUBLIC_BASE_URL: 'https://music.example',
    MCP_AUTH_MODE: 'bearer',
    MCP_API_KEY: 'k'.repeat(40),
    MCP_OAUTH_OWNER_SECRET: 'o'.repeat(40),
    MCP_OAUTH_STORE_PATH: join(directory, 'oauth.json'),
    MCP_OAUTH_CLIENTS_PATH: join(directory, 'clients.json'),
    JAMRELAY_TOOLSET: 'all',
    LOG_LEVEL: 'silent',
    ...extra,
  });
  const spotify = fakeSpotify();
  spotify.set('p'.repeat(22), [trackEntry(1)]);
  const listener = createApp(cfg, {
    registry: spotify.registry,
    client: spotify.client as any,
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => listener.once('listening', resolve));
  cleanup.push(() => new Promise((resolve) => listener.close(resolve)));
  const root = `http://127.0.0.1:${(listener.address() as any).port}`;
  const rpc = async (
    method: string,
    params: unknown = {},
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(`${root}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${'k'.repeat(40)}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const text = await response.text();
    const json = text.startsWith('{') ? text : text.split('data:').pop()!;
    return { status: response.status, body: JSON.parse(json) };
  };
  return { rpc, root, directory, spotify };
}

describe('request boundary', () => {
  it('rejects foreign browser origins and accepts its own and none', async () => {
    const { rpc } = await server();
    expect((await rpc('ping', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await rpc('ping', {}, { origin: 'https://music.example' })).status).toBe(200);
    expect((await rpc('ping', {}, { origin: 'https://chatgpt.com' })).status).toBe(200);
    expect((await rpc('ping')).status).toBe(200);
  });

  it('does not let a client choose its rate limit identity', async () => {
    const { root } = await server({ TRUST_PROXY: 'false' });
    const statuses = new Set<number>();
    for (let i = 0; i < 40; i++)
      statuses.add(
        (
          await fetch(`${root}/oauth/token`, {
            method: 'POST',
            headers: { 'x-forwarded-for': `10.0.0.${i}` },
          })
        ).status,
      );
    expect(statuses).toContain(429);
  });

  it('parses TRUST_PROXY strictly', () => {
    expect(trustProxySetting('true')).toBe(1);
    expect(trustProxySetting('false')).toBe(false);
    expect(trustProxySetting('10.0.0.0/8, loopback')).toEqual(['10.0.0.0/8', 'loopback']);
    expect(trustProxySetting('yes')).toBeUndefined();
    expect(() => getConfig({ PUBLIC_BASE_URL: 'http://localhost', TRUST_PROXY: 'yes' })).toThrow();
  });

  it('serves liveness, readiness and token protected metrics', async () => {
    const { root } = await server({ METRICS_TOKEN: 'metrics-token' });
    expect((await fetch(`${root}/livez`)).status).toBe(200);
    expect((await fetch(`${root}/readyz`)).status).toBe(200);
    expect((await fetch(`${root}/metrics`)).status).toBe(401);
    const metrics = await fetch(`${root}/metrics`, {
      headers: { authorization: 'Bearer metrics-token' },
    });
    expect(await metrics.text()).toContain('jamrelay_heap_used_bytes');
  });
});

describe('safe mode and server info', () => {
  it('hides and refuses every change while safe mode is on', async () => {
    const { rpc, spotify } = await server({ JAMRELAY_SAFE_MODE: 'true' });
    const listed = (await rpc('tools/list')).body.result.tools;
    expect(listed.map((tool: any) => tool.name)).not.toContain('smart_shuffle_playlist');
    await rpc('tools/call', { name: 'create_playlist', arguments: { name: 'x' } });
    expect(spotify.writes).toEqual([]);
    const info = await rpc('tools/call', { name: 'get_server_info', arguments: {} });
    expect(info.body.result.structuredContent).toMatchObject({
      safe_mode: true,
      tool_profile: 'all',
    });
    expect(JSON.stringify(info.body)).not.toContain('k'.repeat(40));
  });
});

describe('permissions and stored state', () => {
  it('adds later accounts to the API key grant until the owner edits it', async () => {
    const { directory } = await server();
    const store = new McpOAuthStore(join(directory, 'oauth.json'));
    await store.ensureLegacyApiGrant(['spotify-default']);
    await store.ensureLegacyApiGrant(['spotify-default', 'youtube-default']);
    expect((await store.getGrant('api-key'))!.connectionIds).toContain('youtube-default');
    await store.setGrant('api-key', ['spotify-default'], ['catalog.read']);
    await store.ensureLegacyApiGrant(['spotify-default', 'youtube-default']);
    expect((await store.getGrant('api-key'))!.connectionIds).toEqual(['spotify-default']);
  });

  it('keeps every credential written concurrently by separate instances', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'jamrelay-credentials-'));
    cleanup.push(() => rm(directory, { recursive: true, force: true }));
    const key = randomBytes(32).toString('base64');
    const path = join(directory, 'credentials.json');
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        new EncryptedCredentialStore(path, key).save(`connection-${i}`, { i }),
      ),
    );
    expect(await new EncryptedCredentialStore(path, key).list()).toHaveLength(10);
  });
});

describe('untrusted provider text and matching', () => {
  it('removes invisible characters and bounds free text, leaving identifiers alone', () => {
    const clean = sanitizeProviderText({
      id: 'a​b',
      items: [{ name: 'Ig‮nore​ this', description: 'x'.repeat(5000) }],
    });
    expect(clean.id).toBe('a​b');
    expect(clean.items[0]!.name).toBe('Ignore this');
    expect(clean.items[0]!.description.length).toBe(2001);
  });

  it('matches remasters but not live versions or partial artist names', () => {
    const candidate = (name: string, artist: string) => ({
      id: '1',
      name,
      artists: [{ name: artist }],
    });
    expect(
      scoreTrack(
        candidate('Yesterday - Remastered 2009', 'The Beatles'),
        'Yesterday',
        'The Beatles',
      ),
    ).toBeGreaterThanOrEqual(0.75);
    expect(scoreTrack(candidate('One (Live)', 'U2'), 'One', 'U2')).toBeLessThan(0.75);
    expect(scoreTrack(candidate('Run', 'ABBA'), 'Run', 'AB')).toBeLessThan(0.75);
  });

  it('turns network failures into an actionable error', () => {
    expect(toApiError(new TypeError('fetch failed'))).toMatchObject({ code: 'NETWORK_ERROR' });
  });
});

describe('MCP wire errors', () => {
  it('answers malformed JSON with a JSON-RPC parse error', async () => {
    const { root } = await server();
    const response = await fetch(`${root}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${'k'.repeat(40)}`, 'content-type': 'application/json' },
      body: '{bad',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32700 } });
  });

  it('reports refused calls in the same shape as failed ones', async () => {
    const { rpc } = await server();
    const result = (
      await rpc('tools/call', {
        name: 'get_playlist',
        arguments: { playlist_id: 'p'.repeat(22), connection_id: 'unknown' },
      })
    ).body.result;
    expect(result.isError).toBe(true);
    expect(result.structuredContent.error).toMatchObject({ code: 'CONNECTION_NOT_GRANTED' });
    const list = (await rpc('tools/call', { name: 'get_connections', arguments: {} })).body.result;
    expect(list.structuredContent ?? {}).not.toBeInstanceOf(Array);
  });
});

describe('output schemas', () => {
  it('advertises them and returns results that satisfy them', async () => {
    const { rpc } = await server();
    const tools = (await rpc('tools/list')).body.result.tools;
    const described = tools.filter((tool: any) => tool.outputSchema).map((tool: any) => tool.name);
    expect(described).toEqual(
      expect.arrayContaining(['get_server_info', 'get_playlist_tracks', 'get_my_playlists']),
    );
    for (const [name, args] of [
      ['get_server_info', {}],
      ['get_playlist_tracks', { playlist_id: 'p'.repeat(22) }],
    ] as const) {
      const result = (await rpc('tools/call', { name, arguments: args })).body.result;
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toBeDefined();
    }
  });
});

describe('migration checksums', () => {
  it('accepts what older releases recorded, for doctor and the migrator alike', async () => {
    const { acceptedChecksums } = await import('../src/db/database.js');
    const { createHash } = await import('node:crypto');
    const crlf = createHash('sha256').update('a;\r\nb;\r\n').digest('hex');
    expect(acceptedChecksums('0002_x.sql', 'a;\nb;\n')).toContain(crlf);
    expect(acceptedChecksums('0002_x.sql', 'a;\nc;\n')).not.toContain(crlf);
    expect(acceptedChecksums('0001_state_db.sql', '')).toContain(
      '2348b200e81c0014431a31e0ca4dd9d38de30ec120dc4336da353ef564182771',
    );
  });
});

it('reports an unknown tool as unknown, not as a missing permission', async () => {
  const { rpc } = await server();
  const { body } = await rpc('tools/call', { name: 'no_such_tool', arguments: {} });
  expect(JSON.stringify(body)).toMatch(/not found|unknown/i);
  expect(JSON.stringify(body)).not.toContain('PERMISSION_NOT_GRANTED');
});
