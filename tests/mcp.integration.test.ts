import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { registerTools, TOOL_DEFINITIONS } from '../src/mcp/tools/index.js';
import { harness } from './fixtures/harness.js';
import { TOOLS, TOOLSETS } from '../src/mcp/tool-manifest.js';
import { LEGACY_TOOLS } from '../src/mcp/legacy-tools.js';
import { createApp } from '../src/index.js';
function wire(raw: string) {
  if (raw.trimStart().startsWith('event:')) {
    const data = raw.split('\n').find((x) => x.startsWith('data:'));
    return JSON.parse((data ?? 'data:{}').slice(5).trim());
  }
  return JSON.parse(raw);
}
async function rpc(handler: any, body: unknown) {
  const response = await handler.fetch(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(body),
    }),
  );
  return wire(await response.text());
}
describe('MCP handler', () => {
  it('initializes, lists tools, and invokes a mocked tool', async () => {
    const handler = createMcpHandler(
      () => {
        const s = new McpServer({ name: 'test', version: '1' });
        s.registerTool(
          'mock_ping',
          { title: 'Mock ping', description: 'test', inputSchema: {} },
          async () => ({ content: [{ type: 'text', text: 'pong' }] }),
        );
        return s;
      },
      { legacy: 'stateless', responseMode: 'json' },
    );
    const init = await rpc(handler, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      },
    });
    expect(init.result?.serverInfo?.name ?? init.error).toBe('test');
    const listed = await rpc(handler, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    expect(listed.result.tools.some((x: any) => x.name === 'mock_ping')).toBe(true);
    const called = await rpc(handler, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'mock_ping', arguments: {} },
    });
    expect(called.result.content[0].text).toBe('pong');
  });
});
describe('tool catalog', () => {
  it('describes, secures and groups every tool exactly once', () => {
    const names = TOOL_DEFINITIONS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(Object.keys(TOOLS).sort());
    for (const [profile, tools] of Object.entries(TOOLSETS))
      for (const name of tools) expect(names, `${profile} lists ${name}`).toContain(name);
    for (const { name, description } of TOOL_DEFINITIONS)
      expect(description.length, name).toBeLessThan(400);
  });
  it('points every name of 2.0 to a tool that exists', () => {
    expect(Object.keys(LEGACY_TOOLS).length).toBeGreaterThan(60);
    for (const [name, { tools, how }] of Object.entries(LEGACY_TOOLS)) {
      expect(TOOLS, name).not.toHaveProperty(name);
      expect(how, name).toBeTruthy();
      for (const tool of tools) expect(TOOLS, `${name} -> ${tool}`).toHaveProperty(tool);
    }
  });
  it('stays small enough for a model to read', async () => {
    const size = async (toolset: any) => {
      const h = await harness({ toolset });
      const handler = createMcpHandler(
        () => {
          const s = new McpServer({ name: 'jamrelay', version: '1' });
          registerTools(s, h.services, { toolset, safeMode: false });
          return s;
        },
        { legacy: 'stateless' },
      );
      const { result } = await rpc(handler, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
      const edit = result.tools.find((x: any) => x.name === 'plan_playlist_edit');
      expect(edit.annotations.readOnlyHint).toBe(true);
      expect(Object.keys(edit.inputSchema.$defs)).toEqual(
        expect.arrayContaining(['Where', 'Source']),
      );
      return JSON.stringify(result).length;
    };
    // 2.0 needed 64 kB for its 96 tools.
    expect(await size('all')).toBeLessThan(54_000);
    expect(await size('essential')).toBeLessThan(30_000);
  });
  it('refuses unknown parameters everywhere', () => {
    for (const { name, input } of TOOL_DEFINITIONS) {
      const result = input.safeParse({ surely_not_a_parameter: 1 });
      expect(
        result.error?.issues.some((issue: any) => issue.code === 'unrecognized_keys'),
        name,
      ).toBe(true);
    }
  });
});
it('serves the real Express app with bearer auth and MCP v2 discovery/calls', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jamrelay-mcp-http-'));
  const cfg: any = {
    SPOTIFY_CLIENT_ID: 'id',
    SPOTIFY_CLIENT_SECRET: 'secret',
    SPOTIFY_REDIRECT_URI: 'https://example.com/cb',
    TOKEN_ENCRYPTION_KEY: 'unused',
    PORT: 0,
    HOST: '127.0.0.1',
    PUBLIC_BASE_URL: 'http://localhost',
    LOG_LEVEL: 'silent',
    MCP_AUTH_MODE: 'bearer',
    MCP_API_KEY: 'test-key',
    MCP_OAUTH_STORE_PATH: join(directory, 'oauth.json'),
    TRUST_PROXY: 'false',
    SPOTIFY_MARKET: 'PL',
    JAMRELAY_TOOLSET: 'all',
  };
  const app = createApp(cfg, {
    auth: { connected: async () => false } as any,
    client: { request: async () => null, json: async () => null } as any,
    logger: { info() {}, warn() {} } as any,
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address() as any;
    const url = 'http://127.0.0.1:' + address.port + '/mcp';
    const modernMeta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    };
    let response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(response.status).toBe(401);
    response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-key',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'server/discover',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'server/discover',
        params: { _meta: modernMeta },
      }),
    });
    expect(response.status).toBe(200);
    const discovery: any = wire(await response.text());
    expect(discovery.result.resultType).toBe('complete');
    expect(discovery.result.supportedVersions).toContain('2026-07-28');
    response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-key',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/list',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/list',
        params: { _meta: modernMeta },
      }),
    });
    expect(response.status).toBe(200);
    const listed: any = wire(await response.text());
    // Nothing is connected, so only what works without an account is offered.
    const names = listed.result.tools.map((t: any) => t.name);
    expect(names).toEqual(expect.arrayContaining(['get_connections', 'get_server_info']));
    expect(names).not.toContain('search');
    response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-key',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'smart_shuffle_playlist', arguments: { playlist_id: 'x' } },
      }),
    });
    const replaced = JSON.parse(wire(await response.text()).result.content[0].text);
    expect(replaced.error).toMatchObject({
      code: 'TOOL_REPLACED',
      details: { use: expect.arrayContaining(['plan_playlist_edit']) },
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});
