// Calls tools against a controlled provider and fails if the heap keeps growing.
// Usage: npm run soak -- [calls]
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getConfig } from '../src/config.js';
import { closeDatabase, initializeDatabase } from '../src/db/database.js';
import { createApp } from '../src/index.js';
import { fakeSpotify, trackEntry, uriOf } from '../tests/fixtures/fake-spotify.js';

const total = Number(process.argv[2] ?? 2000);
const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error('Run with node --expose-gc.');

const directory = await mkdtemp(join(tmpdir(), 'jamrelay-soak-'));
initializeDatabase({ dataDir: directory });
const key = 'k'.repeat(40);
const cfg = getConfig({
  PUBLIC_BASE_URL: 'http://localhost',
  MCP_AUTH_MODE: 'bearer',
  MCP_API_KEY: key,
  MCP_OAUTH_STORE_PATH: join(directory, 'oauth.json'),
  MCP_OAUTH_CLIENTS_PATH: join(directory, 'clients.json'),
  JAMRELAY_TOOLSET: 'all',
  LOG_LEVEL: 'silent',
});
const spotify = fakeSpotify();
const playlist = 'p'.repeat(22);
spotify.set(
  playlist,
  Array.from({ length: 120 }, (_, i) => trackEntry(i)),
);
const server = createApp(cfg, {
  registry: spotify.registry,
  client: spotify.client as never,
}).listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`;

const calls: Array<[string, Record<string, unknown>]> = [
  ['get_playlist', { playlist_id: playlist }],
  ['analyze_playlist', { playlist_id: playlist, sections: ['duplicates', 'spacing', 'taste'] }],
  [
    'plan_playlist_edit',
    { playlist_id: playlist, operations: [{ op: 'shuffle' }, { op: 'space', artist_gap: 2 }] },
  ],
  ['add_tracks_to_playlist', { playlist_id: playlist, tracks: [uriOf(1)] }],
  ['smart_next', { from: { type: 'playlist', ids: [playlist] } }],
  ['get_server_info', {}],
];
const call = async (index: number) => {
  const [name, args] = calls[index % calls.length]!;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: index,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const body = await response.text();
  if (!body.includes('"result"') || body.includes('"isError":true'))
    throw new Error(`${name}: ${body.slice(0, 500)}`);
};
const heap = () => {
  gc();
  gc();
  spotify.writes.length = 0;
  return Math.round(process.memoryUsage().heapUsed / 1e6);
};

for (let i = 0; i < 300; i++) await call(i); // warm up caches and JIT
const baseline = heap();
const started = Date.now();
for (let i = 0; i < total; i++) {
  await call(i);
  if ((i + 1) % Math.ceil(total / 5) === 0) console.log(`${i + 1} calls: heap ${heap()} MB`);
}
const growth = heap() - baseline;
console.log(
  `baseline ${baseline} MB, growth ${growth} MB, ${Math.round((total * 1000) / (Date.now() - started))} calls/s`,
);
server.closeAllConnections();
server.close();
closeDatabase();
await rm(directory, { recursive: true, force: true });
if (growth > 50) {
  console.error('FAIL: heap grew more than 50 MB');
  process.exitCode = 1;
}
