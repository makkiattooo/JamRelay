import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDatabase, initializeDatabase } from '../src/db/database.js';
import { createJob, updateJobPayload, setJobStatus } from '../src/db/jobs.js';
import { listAudit } from '../src/db/audit.js';
import { toolContext } from '../src/mcp/context.js';
import { registerTools } from '../src/mcp/tools.js';
import { SpotifyClient } from '../src/spotify/client.js';
import { fakeSpotify, trackEntry, uriOf } from './fixtures/fake-spotify.js';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'jamrelay-regressions-'));
  initializeDatabase({ dataDir: directory });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  closeDatabase();
  await rm(directory, { recursive: true, force: true });
});

function setup() {
  const spotify = fakeSpotify();
  const tools = new Map<string, (args: any) => Promise<any>>();
  registerTools(
    {
      registerTool: (name: string, _config: unknown, callback: any) => {
        tools.set(name, callback);
        return { disable() {} };
      },
    } as any,
    spotify.client as any,
    undefined,
    true,
    spotify.registry,
    'all',
  );
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await tools.get(name)!(args);
    return result.structuredContent ?? JSON.parse(result.content[0].text);
  };
  return { spotify, call };
}
const as = <T>(permissions: string[], work: () => Promise<T>) =>
  toolContext.run(
    {
      requestId: 'test',
      signal: new AbortController().signal,
      deadlineAt: Date.now() + 60_000,
      mcpAccess: { clientId: 'client', connectionIds: ['spotify-default'], permissions },
    },
    work,
  );

describe('permissions', () => {
  it('needs playlist.destructive to overwrite a playlist, whatever the tool', async () => {
    const { spotify, call } = setup();
    const [source, target] = ['s'.repeat(22), 't'.repeat(22)];
    spotify.set(source, [trackEntry(1), trackEntry(2)]);
    spotify.set(target, [trackEntry(3)]);
    const merge = () =>
      call('merge_playlists_smart', {
        playlist_ids: [source, source],
        target_playlist_id: target,
        dry_run: false,
        deduplicate: 'exact',
        balance_artists: false,
      });
    const denied = await as(['playlist.write', 'playlist.read'], merge);
    expect(denied.error.code).toBe('PERMISSION_NOT_GRANTED');
    expect(spotify.writes).toEqual([]);
    await as(['playlist.write', 'playlist.read', 'playlist.destructive'], merge);
    expect(spotify.uris(target)).toEqual([uriOf(1), uriOf(2)]);
  });
});

describe('history and jobs', () => {
  it('can undo a personalization rewrite and records it in the audit log', async () => {
    const { spotify, call } = setup();
    const playlist = 'u'.repeat(22);
    spotify.set(playlist, [trackEntry(1), trackEntry(2), trackEntry(3)]);
    const before = spotify.uris(playlist);
    await call('personalize_playlist', {
      playlist_id: playlist,
      dry_run: false,
      min_artist_gap: 0,
      seed: 5,
    });
    await call('undo_last_playlist_change', { playlist_id: playlist, dry_run: false });
    expect(spotify.uris(playlist)).toEqual(before);
    expect(listAudit().map((row: any) => row.tool)).toEqual([
      'undo_last_playlist_change',
      'personalize_playlist',
    ]);
  });

  it('shows a resolved job as ready to commit without authorization records', async () => {
    const { call } = setup();
    const id = createJob('bulk_add_tracks', { playlist_id: 'x' }, [{ id: 'y' }]);
    setJobStatus(id, 'running');
    updateJobPayload(id, { provider: 'spotify', phase: 'ready_to_commit' });
    const job = await call('get_job_status', { job_id: id, offset: 0, limit: 5 });
    expect(job.status).toBe('ready_to_commit');
    expect(job).not.toHaveProperty('authorization');
    expect(job).not.toHaveProperty('ownerClientId');
  });

  it('answers diagnostics without assuming Spotify', async () => {
    const { call } = setup();
    const status = await call('get_rate_limit_status', { connection_id: 'soundcloud-default' });
    expect(status.error).toBeUndefined();
  });
});

describe('Spotify search paging', () => {
  it('never asks for more than ten results at once', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input);
      const limit = Number(url.searchParams.get('limit'));
      requests.push(`${url.searchParams.get('offset')}+${limit}`);
      const items = Array.from({ length: limit }, (_, i) => ({ id: String(i) }));
      return new Response(JSON.stringify({ tracks: { items, next: 'more' } }));
    });
    const client = new SpotifyClient({ accessToken: async () => 'token' } as any);
    const page = await client.request<any>('/search?q=a&type=track&limit=25&offset=0');
    expect(requests).toEqual(['0+10', '10+10', '20+5']);
    expect(page.tracks.items).toHaveLength(25);
  });
});
