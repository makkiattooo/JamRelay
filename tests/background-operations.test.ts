import { describe, expect, it } from 'vitest';
import {
  cancelJob,
  createJob,
  getJob,
  getJobItems,
  recoverInterruptedJobs,
  reserveJobCommit,
  updateJobPayload,
  updateJobItem,
} from '../src/db/jobs.js';
import { JobRunner, providerJobResolver } from '../src/db/job-runner.js';
import { commitJob } from '../src/playlists/add.js';
import { recoverInterruptedPlans } from '../src/playlists/plans.js';
import { toPlaylistTrack } from '../src/playlists/normalize.js';
import { getDatabase } from '../src/db/database.js';
import { song, trackEntry, uriOf } from './fixtures/fake-spotify.js';
import { as, harness } from './fixtures/harness.js';

type Harness = Awaited<ReturnType<typeof harness>>;
const until = async (done: () => boolean) => {
  const end = Date.now() + 4000;
  while (!done() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  expect(done()).toBe(true);
};
const run = async (h: Harness, id: number, done: () => boolean) => {
  const { registry, resolver, playlists } = h.services;
  const runner = new JobRunner(
    providerJobResolver(registry, resolver),
    undefined,
    undefined,
    (job) => commitJob(playlists, job),
  );
  runner.start();
  try {
    await until(done);
  } finally {
    await runner.stop();
  }
  return h.call('get_operation', { operation_id: `job_${id}` });
};
const titles = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ title: `Tune ${i} x`, artist: `Band ${i}` }));
const number = (id: string) => Number(id.replace('job_', ''));

describe('adding by title', () => {
  it('adds a few at once, without duplicates, at the given place', async () => {
    const h = await harness();
    h.spotify.learn(song('Alpha', 'Ann'), trackEntry(1));
    const id = h.playlist([trackEntry(1), trackEntry(2)]);
    const add = (tracks: unknown[], extra: object = {}) =>
      h.call('add_tracks_to_playlist', { playlist_id: id, tracks, ...extra });
    expect(await add([{ title: 'alpha', artist: 'ann' }, uriOf(1)], { position: 0 })).toMatchObject(
      { ok: true, added: 1, already_present: 1 },
    );
    expect(h.spotify.names(id)).toEqual(['Alpha', 'Song 1', 'Song 2']);
    expect(await add([uriOf(1)], { skip_existing: false })).toMatchObject({ added: 1 });
    expect(h.spotify.names(id)).toHaveLength(4);
  });
  it('adds nothing when a title is unclear, unless told to go on', async () => {
    const h = await harness();
    h.spotify.learn(song('Alpha', 'Ann'));
    const id = h.playlist([]);
    const tracks = [
      { title: 'Alpha', artist: 'Ann' },
      { title: 'Missing', artist: 'Nobody' },
    ];
    const refused = await h.call('add_tracks_to_playlist', { playlist_id: id, tracks });
    expect(refused).toMatchObject({ ok: false, unresolved: [{ title: 'Missing' }] });
    expect(h.spotify.names(id)).toEqual([]);
    const rest = await h.call('add_tracks_to_playlist', { playlist_id: id, tracks, strict: false });
    expect(rest).toMatchObject({ ok: true, added: 1, unresolved: [{}] });
  });
  it('creates a private playlist, with or without tracks', async () => {
    const h = await harness();
    h.spotify.learn(trackEntry(1));
    const empty = await h.call('create_playlist', { name: 'Empty' });
    expect(h.spotify.details(empty.playlist_id)).toMatchObject({ public: false });
    const full = await h.call('create_playlist', {
      name: 'Full',
      tracks: [uriOf(1)],
      public: true,
    });
    expect(h.spotify.names(full.playlist_id)).toEqual(['Song 1']);
    expect(h.spotify.details(full.playlist_id)).toMatchObject({ public: true });
  });
});

describe('background jobs', () => {
  it('looks up long lists in the background and adds them by itself', async () => {
    const h = await harness();
    h.spotify.learn(...titles(40).map((x) => song(x.title, x.artist)));
    const id = h.playlist([trackEntry(1)]);
    const started = await h.call('add_tracks_to_playlist', { playlist_id: id, tracks: titles(40) });
    expect(started).toMatchObject({ status: 'running', tracks: 40 });
    const job = number(started.operation_id);
    const result = await run(h, job, () => getJob(job).status === 'completed');
    expect(result).toMatchObject({ status: 'completed', found: 40, result: { added: 40 } });
    expect(h.spotify.names(id).slice(0, 3)).toEqual(['Song 1', 'Tune 0 x', 'Tune 1 x']);
    expect(await commitJob(h.services.playlists, job)).toMatchObject({ already_applied: true });
    expect(h.spotify.names(id)).toHaveLength(41);
  });
  it('waits for a decision when something is unclear', async () => {
    const h = await harness();
    h.spotify.learn(...titles(29).map((x) => song(x.title, x.artist)));
    const id = h.playlist([]);
    const started = await h.call('add_tracks_to_playlist', { playlist_id: id, tracks: titles(30) });
    const job = number(started.operation_id);
    const status = await run(h, job, () => getJob(job).payload.phase === 'ready_to_commit');
    expect(status).toMatchObject({
      status: 'needs_decision',
      found: 29,
      not_found: 1,
      unresolved: [{ title: 'Tune 29 x' }],
    });
    expect(h.spotify.writes).toEqual([]);
    const committed = await h.call('manage_operation', {
      operation_id: started.operation_id,
      action: 'commit',
    });
    expect(committed).toMatchObject({ ok: true, added: 29, not_found: 1 });
  });
  const ready = (h: Harness, playlistId: string, uris: string[], extra: object = {}) => {
    const id = createJob(
      'add_tracks',
      { phase: 'ready_to_commit', playlist_id: playlistId, strict: true, ...extra },
      uris.map(() => ({})),
    );
    h.spotify.learn(...uris.map((uri, i) => trackEntry(i, { uri })));
    getJobItems(id).forEach((row, i) =>
      updateJobItem(row.id, 'completed', { resolution: { status: 'matched', uri: uris[i] } }),
    );
    return id;
  };
  it('writes once, whoever asks', async () => {
    const h = await harness();
    const id = h.playlist([]);
    const job = ready(h, id, [uriOf(1), uriOf(2)]);
    const commit = () =>
      h.call('manage_operation', { operation_id: `job_${job}`, action: 'commit' });
    const results = await Promise.all([commit(), commit()]);
    expect(results.filter((x) => x.ok && !x.already_applied)).toHaveLength(1);
    expect(h.spotify.uris(id)).toEqual([uriOf(1), uriOf(2)]);
  });
  it('honours the options of jobs that 2.0 stored', async () => {
    const h = await harness();
    const id = h.playlist([trackEntry(1)]);
    const job = ready(h, id, [uriOf(2), uriOf(1), uriOf(2)], { skip_duplicates: true });
    await commitJob(h.services.playlists, job);
    expect(h.spotify.uris(id)).toEqual([uriOf(1), uriOf(2)]);
  });
  it('refuses tracks that were found for another account', async () => {
    const h = await harness();
    const id = h.playlist([]);
    const job = ready(h, id, [uriOf(1)]);
    updateJobItem(getJobItems(job)[0].id, 'completed', {
      resolution: { uri: uriOf(1), connection_id: 'other' },
    });
    await expect(commitJob(h.services.playlists, job)).rejects.toThrow('target_mismatch');
    expect(getJob(job).commitState).toBe('none');
  });
  it('reports a failed write as failed and puts the playlist back', async () => {
    const h = await harness();
    const id = h.playlist([trackEntry(500)]);
    const uris = Array.from({ length: 150 }, (_, i) => uriOf(i));
    const job = ready(h, id, uris);
    h.spotify.faults.write = (_method, call) => call === 2;
    const result = await commitJob(h.services.playlists, job);
    expect(result).toMatchObject({ ok: false, failure: { restored: true } });
    expect(h.spotify.uris(id)).toEqual([uriOf(500)]);
    expect(getJob(job).status).toBe('failed');
  });
  it('is finished after a crash in the middle of writing', async () => {
    const h = await harness();
    const id = h.playlist([]);
    const uris = Array.from({ length: 150 }, (_, i) => uriOf(i));
    const job = ready(h, id, uris);
    // The state a process leaves behind when it dies after the first hundred tracks.
    const { playlists } = h.services;
    const connection = playlists.connection({ connection_id: 'spotify-default' });
    const tracks = uris.map((uri, i) => toPlaylistTrack({ ...trackEntry(i, { uri }) }));
    const plan = await playlists.previewTracks(connection, 'add', tracks, {
      playlistId: id,
      mode: 'append',
    });
    reserveJobCommit(job);
    updateJobPayload(job, { ...getJob(job).payload, plan_id: plan.plan_id });
    getDatabase()
      .prepare("UPDATE operation_plans SET status='applying' WHERE id=?")
      .run(plan.plan_id!);
    await h.spotify.client.json(`/playlists/${id}/items`, { uris: uris.slice(0, 100) }, 'POST');
    recoverInterruptedJobs();
    recoverInterruptedPlans();
    expect(h.spotify.uris(id)).toHaveLength(100);
    expect(getJob(job)).toMatchObject({ commitState: 'uncertain' });
    const resumed = await h.call('manage_operation', {
      operation_id: `job_${job}`,
      action: 'resume',
    });
    expect(resumed.ok).toBe(true);
    expect(h.spotify.uris(id)).toEqual(uris);
    expect(getJob(job).status).toBe('completed');
  });
  it('can be cancelled before it writes, and belongs to one client', async () => {
    const h = await harness();
    const id = h.playlist([]);
    const permissions = ['playlist.write', 'playlist.read'];
    const started = await as(permissions, () =>
      h.call('add_tracks_to_playlist', { playlist_id: id, tracks: titles(30) }),
    );
    const { operation_id } = started;
    const manage = () => h.call('manage_operation', { operation_id, action: 'cancel' });
    const other = await as(permissions, manage, { clientId: 'someone-else' });
    expect(other.error.code).toBe('JOB_ACCESS_DENIED');
    expect((await as(permissions, manage)).status).toBe('cancelled');
    expect(cancelJob(number(operation_id))).toBe(false);
    const again = await as(permissions, () =>
      h.call('manage_operation', { operation_id, action: 'resume' }),
    );
    expect(again.error).toBeDefined();
  });
});

describe('plans', () => {
  it('expire, can be cancelled and are listed', async () => {
    const h = await harness();
    const id = h.playlist([trackEntry(1), trackEntry(2)]);
    const plan = () =>
      h.call('plan_playlist_edit', {
        playlist_id: id,
        operations: [{ op: 'trim', max_tracks: 1 }],
      });
    const { plan_id } = await plan();
    const cancel = { operation_id: plan_id, action: 'cancel' };
    expect(await h.call('manage_operation', cancel)).toMatchObject({ status: 'cancelled' });
    expect((await h.call('apply_plan', { plan_id })).error).toBeDefined();
    const old = (await plan()).plan_id;
    getDatabase().prepare('UPDATE operation_plans SET expires_at=1 WHERE id=?').run(old);
    expect((await h.call('get_operation', { operation_id: old })).status).toBe('expired');
    expect((await h.call('apply_plan', { plan_id: old })).error.code).toBe('PLAN_EXPIRED');
    expect((await h.call('get_operation')).plans).toHaveLength(2);
    expect(h.spotify.writes).toEqual([]);
  });
});

describe('import and export', () => {
  it.each(['json', 'csv', 'm3u8', 'txt'])('goes there and back as %s', async (format) => {
    const h = await harness();
    const id = h.playlist([song('Alpha', 'Ann'), song('Beta, "quoted"', 'Bob')]);
    const text = await h.call('export_playlist', { playlist_id: id, format });
    expect(text).toMatchObject({ tracks: 2, total: 2 });
    const check = await h.call('import_playlist', {
      content: text.content,
      format,
      dry_run: true,
    });
    expect(check).toMatchObject({ ok: true, tracks: 2 });
    expect(h.spotify.writes).toEqual([]);
    const done = await h.call('import_playlist', { content: text.content, format, name: 'Copy' });
    expect(h.spotify.names(done.playlist_id)).toEqual(['Alpha', 'Beta, "quoted"']);
  });
  it('exports in parts and refuses text without tracks', async () => {
    const h = await harness();
    const id = h.playlist(Array.from({ length: 30 }, (_, i) => trackEntry(i)));
    expect(await h.call('export_playlist', { playlist_id: id, limit: 20 })).toMatchObject({
      tracks: 20,
      next_offset: 20,
    });
    const bad = await h.call('import_playlist', { content: '{', format: 'json' });
    expect(bad.error.code).toBe('IMPORT_INVALID');
  });
});

describe('playlist details', () => {
  it('changes only what was given and keeps public and collaborative apart', async () => {
    const h = await harness();
    const { playlist_id } = await h.call('create_playlist', { name: 'Old', public: true });
    const update = (args: object) => h.call('update_playlist_details', { playlist_id, ...args });
    expect((await update({ name: 'New' })).changed).toEqual(['name']);
    expect(h.spotify.details(playlist_id)).toMatchObject({ name: 'New', public: true });
    expect((await update({ collaborative: true })).error.code).toBe('INVALID_ARGUMENT');
    expect((await update({ collaborative: true, public: false })).ok).toBe(true);
    expect((await update({})).error.code).toBe('INVALID_ARGUMENT');
  });
  it('lists, filters and reads playlists in pages', async () => {
    const h = await harness();
    const id = h.playlist(Array.from({ length: 30 }, (_, i) => trackEntry(i)));
    await h.call('create_playlist', { name: 'Road Trip' });
    expect((await h.call('list_playlists')).items).toHaveLength(2);
    expect((await h.call('list_playlists', { query: 'road' })).items).toHaveLength(1);
    const page = await h.call('get_playlist', { playlist_id: id, limit: 10, offset: 25 });
    expect(page.items ?? page.tracks.items ?? page.tracks).toHaveLength(5);
  });
});
