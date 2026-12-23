import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  createJob,
  getJob,
  getJobItems,
  setJobStatus,
  recoverInterruptedJobs,
  claimEligibleJob,
} from '../src/db/jobs.js';
import { closeDatabase, initializeDatabase } from '../src/db/database.js';
import { JobRunner } from '../src/db/job-runner.js';
import { recordRateLimit } from '../src/db/state.js';
import { createApp } from '../src/index.js';
import { SpotifyApiError } from '../src/spotify/errors.js';
import { toolContext } from '../src/mcp/context.js';

let root: string | undefined;
afterEach(async () => {
  closeDatabase();
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
  vi.restoreAllMocks();
});
async function setup() {
  root = await mkdtemp(join(tmpdir(), 'jamrelay-jobs-'));
  initializeDatabase({ dataDir: root, migrationsDir: join(process.cwd(), 'db/migrations') });
}
const directItems = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `spotify:track:${i}` }));
const waitFor = async (fn: () => boolean, timeout = 3000) => {
  const end = Date.now() + timeout;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  expect(fn()).toBe(true);
};

describe('durable job regressions', () => {
  it('normal multi-batch progress does not increment attempts', async () => {
    await setup();
    const id = createJob('bulk_add_tracks', { phase: 'created' }, directItems(30));
    const runner = new JobRunner({ resolve: async () => ({ status: 'matched', id: 'id' }) });
    runner.start();
    await waitFor(() => getJob(id, 0, 1).payload.phase === 'ready_to_commit');
    await runner.stop();
    expect(getJob(id, 0, 1)).toMatchObject({ attempts: 0, status: 'running' });
  });

  it('rate-limit waiting does not increment attempts and respects run_after', async () => {
    await setup();
    recordRateLimit('spotify', 'search', 600);
    const id = createJob('bulk_add_tracks', { phase: 'created' }, [
      { title: 'Blocked', artist: 'Artist' },
    ]);
    const runner = new JobRunner({
      resolve: async () => {
        throw new SpotifyApiError(429, 'RATE_LIMIT_EXCEEDED', 'blocked', 600, false, 'search');
      },
    } as any);
    runner.start();
    await waitFor(() => getJob(id, 0, 1).status === 'waiting');
    await runner.stop();
    const job = getJob(id, 0, 1);
    expect(job.attempts).toBe(0);
    expect(job.runAfter).toBeGreaterThan(Date.now());
    expect(claimEligibleJob(Date.now())).toBeNull();
  });

  it('actual processing failure increments attempts and max_attempts stops retry', async () => {
    await setup();
    const id = createJob(
      'bulk_add_tracks',
      { phase: 'created' },
      [{ title: 'Fails', artist: 'Artist' }],
      1,
    );
    const runner = new JobRunner({
      resolve: async () => {
        throw new Error('retryable');
      },
    } as any);
    runner.start();
    await waitFor(() => getJob(id, 0, 1).status === 'failed');
    await runner.stop();
    expect(getJob(id, 0, 1)).toMatchObject({ attempts: 1, status: 'failed' });
  });

  it('recovery resumes resolving jobs but never requeues committing jobs', async () => {
    await setup();
    const resolving = createJob('bulk_add_tracks', { phase: 'resolving' }, []);
    const committing = createJob(
      'bulk_add_tracks',
      { phase: 'committing', commit_started_at: Date.now() },
      [],
    );
    setJobStatus(resolving, 'running');
    setJobStatus(committing, 'running');
    expect(recoverInterruptedJobs()).toBe(2);
    expect(getJob(resolving, 0, 1)).toMatchObject({
      status: 'pending',
      payload: { phase: 'resolving' },
    });
    expect(getJob(committing, 0, 1)).toMatchObject({
      status: 'failed',
      payload: { phase: 'failed', manual_review: true },
    });
    expect(claimEligibleJob(Date.now())?.toString()).not.toBe(committing.toString());
  });

  it('cancelled jobs are never processed', async () => {
    await setup();
    const id = createJob('bulk_add_tracks', { phase: 'created' }, directItems(1));
    setJobStatus(id, 'cancelled');
    const runner = new JobRunner({
      resolve: async () => {
        throw new Error('must not call');
      },
    } as any);
    runner.start();
    await new Promise((r) => setTimeout(r, 80));
    await runner.stop();
    expect(getJob(id, 0, 1).status).toBe('cancelled');
    expect(getJobItems(id)[0].status).toBe('pending');
  });

  it('aborts active provider work before the runner stop resolves', async () => {
    await setup();
    const id = createJob('bulk_add_tracks', { phase: 'created' }, [
      { title: 'Long running', artist: 'Artist' },
    ]);
    let entered = false;
    const runner = new JobRunner({
      resolve: async () => {
        entered = true;
        await new Promise<void>((_resolve, reject) => {
          const signal = toolContext.get()!.signal;
          signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
        });
        return { status: 'matched', id: 'never' };
      },
    });
    runner.start();
    await waitFor(() => entered);
    await runner.stop();
    expect(getJob(id, 0, 1).status).toBe('running');
    expect(getJobItems(id)[0].status).toBe('pending');
  });
});

describe('Express MCP body limit', () => {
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
    TRUST_PROXY: 'false',
    SPOTIFY_MARKET: 'PL',
    JAMRELAY_TOOLSET: 'all',
  };
  async function request(payload: unknown) {
    await setup();
    const app = createApp(
      { ...cfg, MCP_OAUTH_STORE_PATH: join(root!, 'oauth.json') },
      {
        auth: { connected: async () => true } as any,
        client: { request: async () => null, json: async () => null } as any,
        logger: { info() {}, warn() {} } as any,
      },
    );
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    const address = server.address() as any;
    const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test-key',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(payload),
    });
    await new Promise<void>((r) => server.close(() => r()));
    const raw = await response.text();
    const json = raw.trimStart().startsWith('event:')
      ? raw
          .split('\n')
          .find((line) => line.startsWith('data:'))
          ?.slice(5)
          .trim()
      : raw;
    return { status: response.status, body: JSON.parse(json ?? '{}') };
  }
  const importOf = (count: number, title: string) => ({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'import_playlist',
      arguments: {
        format: 'txt',
        dry_run: true,
        content: Array.from({ length: count }, (_, i) => `${title} ${i}\tArtist ${i}`).join('\n'),
      },
    },
  });
  it('accepts a payload of a thousand tracks', async () => {
    const response = await request(importOf(1000, 'x'.repeat(500)));
    expect(response.status).toBe(200);
    expect(response.body.result?.isError).not.toBe(true);
    expect(JSON.parse(response.body.result.content[0].text)).toMatchObject({ tracks: 1000 });
  });
  it('rejects a payload above 2mb', async () => {
    const response = await request(importOf(5000, 'x'.repeat(500)));
    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({ code: 'INVALID_REQUEST' });
    expect(response.body.error.message).toMatch(/too large/i);
  });
});
