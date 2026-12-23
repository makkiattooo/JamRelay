import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { closeDatabase, getDatabase, initializeDatabase } from '../src/db/database.js';
import {
  createJob,
  getJob,
  getJobItems,
  cancelJob,
  setJobStatus,
  claimEligibleJob,
  retryDelay,
  reserveJobCommit,
  finishJobCommit,
  recoverInterruptedJobs,
  resumeJob,
  updateJobItem,
  listJobs,
} from '../src/db/jobs.js';
import { JobRunner, providerJobResolver } from '../src/db/job-runner.js';
import { toolContext } from '../src/mcp/context.js';
import { ProviderRegistry } from '../src/providers/registry.js';
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'jamrelay-queue-'));
  initializeDatabase({ dataDir: root });
});
afterEach(async () => {
  closeDatabase();
  await rm(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});
const until = async (fn: () => boolean) => {
  const end = Date.now() + 2500;
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  expect(fn()).toBe(true);
};
const access = (clientId: string, connectionIds = ['spotify-default']) => ({
  requestId: 'test',
  signal: new AbortController().signal,
  deadlineAt: Date.now() + 10000,
  mcpAccess: {
    clientId,
    connectionIds,
    permissions: ['playlist.write', 'playlist.read', 'diagnostics.read'],
  },
});
describe('durable queue safety', () => {
  it('atomically claims once across competing SQLite processes', async () => {
    const id = createJob('bulk_add_tracks', {}, []);
    const code = `import {initializeDatabase,closeDatabase} from './src/db/database.ts';import {claimEligibleJob} from './src/db/jobs.ts';initializeDatabase({dataDir:process.argv[1]});console.log(JSON.stringify(claimEligibleJob()));closeDatabase();`;
    const claims = await Promise.all(
      Array.from(
        { length: 3 },
        () =>
          new Promise<number | null>((resolve, reject) => {
            const p = spawn(
              process.execPath,
              ['--import', 'tsx', '--input-type=module', '-e', code, root],
              { cwd: process.cwd() },
            );
            let out = '';
            let err = '';
            p.stdout.on('data', (b) => (out += b));
            p.stderr.on('data', (b) => (err += b));
            p.on('error', reject);
            p.on('close', (n) => (n ? reject(new Error(err)) : resolve(JSON.parse(out.trim()))));
          }),
      ),
    );
    expect(claims.filter((n) => n === id)).toHaveLength(1);
  }, 15000);
  it('never claims a future, cancelled, terminal or reserved job', () => {
    const future = createJob('bulk_add_tracks', {}, []);
    setJobStatus(future, 'waiting', Date.now() + 60000);
    const cancelled = createJob('bulk_add_tracks', {}, []);
    cancelJob(cancelled);
    const terminal = createJob('bulk_add_tracks', {}, []);
    setJobStatus(terminal, 'failed');
    expect(claimEligibleJob()).toBeNull();
    expect(claimEligibleJob(Date.now() + 60001)).toBe(future);
  });
  it('enforces terminal transitions and preserves cancellation against late completions', () => {
    const id = createJob('bulk_add_tracks', {}, [{}]);
    setJobStatus(id, 'running');
    cancelJob(id);
    for (const status of ['pending', 'waiting', 'completed', 'running'] as const)
      expect(setJobStatus(id, status)).toBe(false);
    updateJobItem(getJobItems(id)[0].id, 'completed');
    expect(getJobItems(id)[0].status).toBe('pending');
    expect(resumeJob(id)).toBe(false);
  });
  it('bounds exponential backoff with jitter', () => {
    expect(retryDelay(1, () => 0)).toBe(1000);
    expect(retryDelay(2, () => 0)).toBe(2000);
    expect(retryDelay(3, () => 1)).toBe(5000);
    expect(retryDelay(30, () => 1)).toBe(300000);
  });
  it('persists transient backoff and stops at max attempts', async () => {
    const id = createJob('bulk_add_tracks', {}, [{ title: 'a', artist: 'b' }], 2);
    const runner = new JobRunner({
      resolve: async () => {
        throw new Error('temporary');
      },
    });
    runner.start();
    await until(() => getJob(id).attempts === 1);
    await runner.stop();
    expect(getJob(id).runAfter).toBeGreaterThan(Date.now());
    getDatabase().prepare('UPDATE jobs SET run_after=0 WHERE id=?').run(id);
    const second = new JobRunner({
      resolve: async () => {
        throw new Error('temporary');
      },
    });
    second.start();
    await until(() => getJob(id).status === 'failed');
    await second.stop();
    expect(getJob(id).attempts).toBe(2);
  });
  it('persists connection-scoped 429 cooldown without failed attempts', async () => {
    const id = createJob('bulk_add_tracks', { provider: 'youtube', connection_id: 'yt' }, [
      { title: 'a', artist: 'b' },
    ]);
    const runner = new JobRunner({
      resolve: async () => {
        throw { status: 429, retryAfter: 120, scope: 'search' };
      },
    });
    runner.start();
    await until(() => getJob(id).status === 'waiting');
    await runner.stop();
    expect(getJob(id).runAfter).toBeGreaterThan(Date.now() + 110000);
    expect(getJob(id).attempts).toBe(0);
    expect(
      getDatabase().prepare('SELECT provider,connection_id FROM rate_limit_state').get(),
    ).toMatchObject({ provider: 'youtube', connection_id: 'yt' });
  });
  it('never uses the Spotify resolver for another provider', async () => {
    const registry = new ProviderRegistry();
    const spotify = { resolve: vi.fn() };
    const search = vi.fn(async () => [
      { id: 'video-_1', name: 'Song', artists: [{ name: 'Artist' }] },
    ]);
    registry.register({
      summary: { provider: 'youtube', connectionId: 'yt', capabilities: { catalog: true } },
      catalog: { searchTracks: search, getTrack: async () => null },
    });
    const resolver = providerJobResolver(registry, spotify);
    expect(
      await resolver.resolve(
        { title: 'Song', artist: 'Artist' },
        { provider: 'youtube', connectionId: 'yt' },
      ),
    ).toMatchObject({ status: 'matched', id: 'video-_1' });
    expect(spotify.resolve).not.toHaveBeenCalled();
    await expect(
      resolver.resolve({ title: 'a', artist: 'b' }, { provider: 'spotify', connectionId: 'yt' }),
    ).rejects.toThrow();
  });
  it('fails unknown job executors clearly', async () => {
    const id = createJob('unknown', {}, []);
    const resolve = vi.fn();
    const runner = new JobRunner({ resolve });
    runner.start();
    await until(() => getJob(id).status === 'failed');
    await runner.stop();
    expect(getJob(id).lastErrorCode).toBe('UNKNOWN_JOB_TYPE');
    expect(resolve).not.toHaveBeenCalled();
  });
  it('cooperates with cancellation during an external read and ignores late results', async () => {
    let done!: (r: any) => void;
    let entered = false;
    const id = createJob('bulk_add_tracks', {}, [{ title: 'a', artist: 'b' }]);
    const runner = new JobRunner({
      resolve: async () => {
        entered = true;
        return new Promise((r) => {
          done = r;
        });
      },
    });
    runner.start();
    await until(() => entered);
    cancelJob(id);
    done({ status: 'matched', id: 'a', uri: 'spotify:track:a' });
    await runner.stop();
    expect(getJob(id).status).toBe('cancelled');
    expect(getJobItems(id)[0].status).toBe('pending');
  });
  it('marks interrupted commits for manual review and never resumes or replays them', () => {
    const id = createJob('bulk_add_tracks', { phase: 'ready_to_commit' }, []);
    expect(reserveJobCommit(id)).toBe(true);
    expect(reserveJobCommit(id)).toBe(false);
    recoverInterruptedJobs();
    expect(getJob(id)).toMatchObject({
      status: 'failed',
      commitState: 'uncertain',
      manualReview: 1,
    });
    expect(resumeJob(id)).toBe(false);
    expect(claimEligibleJob()).toBeNull();
  });
  it('recovers read progress but preserves ready and cancelled jobs', () => {
    const read = createJob('bulk_add_tracks', { phase: 'resolving' }, []);
    setJobStatus(read, 'running');
    const ready = createJob('bulk_add_tracks', { phase: 'ready_to_commit' }, []);
    setJobStatus(ready, 'running');
    const cancel = createJob('bulk_add_tracks', {}, []);
    cancelJob(cancel);
    recoverInterruptedJobs();
    expect(getJob(read).status).toBe('pending');
    expect(getJob(ready).payload.phase).toBe('ready_to_commit');
    expect(getJob(cancel).status).toBe('cancelled');
  });
  it('enforces client ownership and connection grants on all job operations', async () => {
    let id = 0;
    await toolContext.run(access('owner'), async () => {
      id = createJob('bulk_add_tracks', {}, []);
      expect(listJobs()).toHaveLength(1);
    });
    for (const context of [access('unrelated'), access('owner', ['other'])])
      await toolContext.run(context, async () => {
        expect(listJobs()).toHaveLength(0);
        expect(() => getJob(id)).toThrow('JOB_ACCESS_DENIED');
        expect(() => cancelJob(id)).toThrow('JOB_ACCESS_DENIED');
        expect(() => resumeJob(id)).toThrow('JOB_ACCESS_DENIED');
      });
  });
  it('does not automatically expose legacy unowned jobs to MCP clients', async () => {
    createJob('bulk_add_tracks', {}, []);
    await toolContext.run(access('client'), async () => expect(listJobs()).toEqual([]));
  });
});

describe('workers', () => {
  it('runs two workers without duplicate resolution', async () => {
    const id = createJob('bulk_add_tracks', {}, [{ title: 'a', artist: 'b' }]);
    const resolve = vi.fn(async () => ({ status: 'matched', id: 'x', uri: 'spotify:track:x' }));
    const a = new JobRunner({ resolve });
    const b = new JobRunner({ resolve });
    a.start();
    b.start();
    await until(() => getJob(id).payload.phase === 'ready_to_commit');
    await Promise.all([a.stop(), b.stop()]);
    expect(resolve).toHaveBeenCalledTimes(1);
  });
  it('fails unsupported provider capabilities without invoking Spotify', async () => {
    const registry = new ProviderRegistry();
    registry.register({
      summary: { provider: 'apple-music', connectionId: 'apple', capabilities: {} },
    });
    const spotify = { resolve: vi.fn() };
    const resolver = providerJobResolver(registry, spotify);
    await expect(
      resolver.resolve(
        { title: 'a', artist: 'b' },
        { provider: 'apple-music', connectionId: 'apple' },
      ),
    ).rejects.toThrow('CAPABILITY_UNSUPPORTED');
    expect(spotify.resolve).not.toHaveBeenCalled();
  });
});

describe('upgrading', () => {
  it('upgrades a populated 0011 job database without changing history', async () => {
    const { mkdirSync, readdirSync, copyFileSync } = await import('node:fs');
    closeDatabase();
    const directory = join(root, 'old-migrations');
    mkdirSync(directory);
    for (const name of readdirSync('db/migrations').filter(
      (n) => /^\d{4}_/.test(n) && Number(n.slice(0, 4)) <= 11,
    ))
      copyFileSync(join('db/migrations', name), join(directory, name));
    const legacyDir = join(root, 'legacy');
    const db = initializeDatabase({ dataDir: legacyDir, migrationsDir: directory });
    const row = db
      .prepare(
        "INSERT INTO jobs(type,status,payload_json,attempts,max_attempts,created_at,updated_at) VALUES ('bulk_add_tracks','waiting','{\"phase\":\"resolving\"}',2,5,1,1)",
      )
      .run();
    const id = Number(row.lastInsertRowid);
    closeDatabase();
    initializeDatabase({ dataDir: legacyDir });
    expect(listJobs(0, 25, { provider: 'spotify', connectionId: 'spotify-default' })).toHaveLength(
      1,
    );
    expect(getJob(id)).toMatchObject({
      status: 'waiting',
      attempts: 2,
      provider: 'spotify',
      connectionId: 'spotify-default',
      ownerClientId: null,
    });
    expect(getDatabase().prepare('PRAGMA integrity_check').get()).toMatchObject({
      integrity_check: 'ok',
    });
  });
});

describe('atomic commit finalization', () => {
  it('persists result and terminal state in one transition', () => {
    const db = getDatabase();
    expect(db.prepare('PRAGMA synchronous').get()).toMatchObject({ synchronous: 1 });
    const prepare = db.prepare.bind(db);
    const barrierLevels: number[] = [];
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (sql.includes('UPDATE jobs SET') && sql.includes("commit_state='reserved'"))
        barrierLevels.push(Number(prepare('PRAGMA synchronous').get()?.synchronous));
      return prepare(sql);
    });
    const id = createJob('bulk_add_tracks', { phase: 'ready_to_commit' }, []);
    expect(reserveJobCommit(id)).toBe(true);
    finishJobCommit(id, { ok: true });
    expect(barrierLevels).toEqual([2, 2]);
    expect(db.prepare('PRAGMA synchronous').get()).toMatchObject({ synchronous: 1 });
    expect(getJob(id)).toMatchObject({
      status: 'completed',
      commitState: 'completed',
      result: '{"ok":true}',
    });
    recoverInterruptedJobs();
    expect(getJob(id).status).toBe('completed');
  });
  it('honors persisted cancellation even when the worker observed an earlier state', () => {
    const id = createJob('bulk_add_tracks', { phase: 'ready_to_commit' }, []);
    reserveJobCommit(id);
    cancelJob(id);
    finishJobCommit(id, { ok: true }, false);
    expect(getJob(id)).toMatchObject({
      status: 'cancelled',
      commitState: 'uncertain',
      manualReview: 1,
    });
  });
});
