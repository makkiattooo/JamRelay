import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { closeDatabase, initializeDatabase } from '../../src/db/database.js';
import { toolContext } from '../../src/mcp/context.js';
import { createServices } from '../../src/mcp/services.js';
import type { ToolsetProfile } from '../../src/mcp/tool-manifest.js';
import { registerTools } from '../../src/mcp/tools/index.js';
import { PlaylistWriter } from '../../src/playlists/writer.js';
import { PlaylistGateway } from '../../src/providers/playlist-gateway.js';
import { TrackResolver } from '../../src/spotify/resolver.js';
import { fakeSpotify, type Entry } from './fake-spotify.js';

const directories: string[] = [];
afterEach(async () => {
  closeDatabase();
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

export async function database() {
  const directory = await mkdtemp(join(tmpdir(), 'jamrelay-test-'));
  directories.push(directory);
  initializeDatabase({ dataDir: directory });
  return directory;
}

let sequence = 0;
/** The playlist cache is process wide, so every playlist needs its own ID. */
export const nextId = () => `P${++sequence}`.padEnd(22, 'z');

/** The real tool layer on a fake Spotify. `call` checks inputs exactly as the MCP server does. */
export async function harness(
  options: { toolset?: ToolsetProfile; safeMode?: boolean; spotify?: any } = {},
) {
  const directory = await database();
  const spotify: ReturnType<typeof fakeSpotify> = options.spotify ?? fakeSpotify();
  const services = createServices(spotify.registry, new TrackResolver(spotify.client as any), {
    writer: new PlaylistWriter(new PlaylistGateway(spotify.registry), [1, 1]),
  });
  const register = () => {
    const tools = new Map<string, { config: any; run: (args: any) => Promise<any> }>();
    registerTools(
      {
        registerTool: (name: string, config: any, run: any) => tools.set(name, { config, run }),
      } as any,
      services,
      { toolset: options.toolset ?? 'all', safeMode: options.safeMode ?? false },
    );
    return tools;
  };
  const tools = register();
  const raw = async (name: string, args: Record<string, unknown> = {}) => {
    const tool = tools.get(name);
    if (!tool) throw new Error(`no tool ${name}`);
    return tool.run(tool.config.inputSchema.parse(args));
  };
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<any> =>
    JSON.parse((await raw(name, args)).content[0].text);
  const playlist = (entries: Entry[]) => {
    const id = nextId();
    spotify.set(id, entries);
    return id;
  };
  /** Plans, applies and returns the names now in the playlist. */
  const edit = async (id: string, operations: unknown[], extra: Record<string, unknown> = {}) => {
    const plan = await call('plan_playlist_edit', { playlist_id: id, operations, ...extra });
    if (plan.status !== 'ready') return { plan, names: spotify.names(id) };
    const applied = await call('apply_plan', { plan_id: plan.plan_id });
    return { plan, applied, names: spotify.names(id) };
  };
  const registry = () => spotify.registry.getConnection('spotify-default')!;
  return { directory, spotify, registry, services, tools, register, raw, call, playlist, edit };
}

export const as = <T>(
  permissions: string[],
  work: () => Promise<T>,
  extra: { clientId?: string; connectionIds?: string[]; tools?: string[] } = {},
) =>
  toolContext.run(
    {
      requestId: 'test',
      signal: new AbortController().signal,
      deadlineAt: Date.now() + 60_000,
      mcpAccess: {
        clientId: 'client',
        connectionIds: ['spotify-default'],
        permissions,
        ...extra,
      },
    },
    work,
  );
