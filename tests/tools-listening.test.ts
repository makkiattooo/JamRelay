import { describe, expect, it } from 'vitest';
import { song, trackEntry, uriOf } from './fixtures/fake-spotify.js';
import { harness } from './fixtures/harness.js';

describe('playback', () => {
  it('describes a track, an episode and silence', async () => {
    const h = await harness();
    expect(await h.call('get_playback')).toMatchObject({ playing: false });
    h.spotify.player.state = {
      is_playing: true,
      progress_ms: 61_000,
      item: h.spotify.object(song('One', 'Ann')),
      device: { id: 'dev1', name: 'Speaker', type: 'Speaker' },
      shuffle_state: true,
      repeat_state: 'off',
    };
    h.spotify.player.queue.push(trackEntry(4));
    const plain = await h.call('get_playback');
    expect(plain).toMatchObject({
      playing: true,
      track: { title: 'One', artist: 'Ann' },
      progress: '1:01',
      shuffle: true,
      device: { name: 'Speaker' },
    });
    expect(plain).not.toHaveProperty('queue');
    const all = await h.call('get_playback', { include: ['devices', 'queue'] });
    expect(all.queue[0].title).toBe('Song 4');
    expect(all.devices).toHaveLength(1);
    h.spotify.player.state.item = {
      id: 'e',
      uri: 'spotify:episode:e',
      type: 'episode',
      name: 'Ep',
    };
    expect((await h.call('get_playback')).track).toMatchObject({ type: 'episode', title: 'Ep' });
  });
  it.each<[Record<string, unknown>, string, unknown]>([
    [{ action: 'pause' }, 'PUT /me/player/pause', undefined],
    [{ action: 'next', device_id: 'd' }, 'POST /me/player/next?device_id=d', undefined],
    [{ action: 'previous' }, 'POST /me/player/previous', undefined],
    [{ action: 'seek', position_ms: 5 }, 'PUT /me/player/seek?position_ms=5', undefined],
    [{ action: 'volume', volume_percent: 0 }, 'PUT /me/player/volume?volume_percent=0', undefined],
    [{ action: 'shuffle', shuffle: false }, 'PUT /me/player/shuffle?state=false', undefined],
    [{ action: 'repeat', repeat: 'track' }, 'PUT /me/player/repeat?state=track', undefined],
    [
      { action: 'transfer', device_id: 'd', start_playing: true },
      'PUT /me/player',
      { device_ids: ['d'], play: true },
    ],
    [
      { action: 'play', uris: [uriOf(1), uriOf(2)], start_at: 1, position_ms: 9 },
      'PUT /me/player/play',
      { uris: [uriOf(1), uriOf(2)], offset: { position: 1 }, position_ms: 9 },
    ],
    [{ action: 'play' }, 'PUT /me/player/play', {}],
  ])('sends %o', async (args, request, body) => {
    const h = await harness();
    expect(await h.call('control_playback', args)).toMatchObject({ ok: true });
    const [command] = h.spotify.player.commands;
    expect(`${command!.method} ${command!.path}`).toBe(request);
    expect(command!.body).toEqual(body);
  });
  it('refuses parameters an action does not use and missing ones', async () => {
    const h = await harness();
    for (const args of [
      { action: 'pause', volume_percent: 3 },
      { action: 'seek' },
      { action: 'transfer' },
      { action: 'play', start_at: 2 },
      { action: 'play', uris: [uriOf(1)], context_uri: 'spotify:album:' + 'a'.repeat(22) },
    ])
      expect((await h.call('control_playback', args)).error.code).toBe('INVALID_ARGUMENT');
    expect(h.spotify.player.commands).toEqual([]);
  });
  it('accepts a 403 only when playback already is as asked', async () => {
    const h = await harness();
    h.spotify.faults.request = (method, path) =>
      method === 'PUT' && /player\/(pause|play)/.test(path)
        ? Object.assign(new Error('Restriction violated'), { status: 403 })
        : undefined;
    h.spotify.player.state = { is_playing: false, item: null };
    expect(await h.call('control_playback', { action: 'pause' })).toMatchObject({
      ok: true,
      note: 'It was already paused.',
    });
    expect((await h.call('control_playback', { action: 'play' })).error).toBeDefined();
  });
  it('queues in order and reports what was not added', async () => {
    const h = await harness();
    h.spotify.learn(trackEntry(1), trackEntry(2), trackEntry(3));
    const uris = [uriOf(1), uriOf(2), uriOf(3)];
    expect(await h.call('add_to_queue', { uris })).toEqual({ ok: true, added: 3 });
    expect(h.spotify.player.queue.map((x) => x.name)).toEqual(['Song 1', 'Song 2', 'Song 3']);
    let calls = 0;
    h.spotify.faults.request = (method, path) =>
      method === 'POST' && path.includes('/queue') && ++calls === 2
        ? new Error('No active device')
        : undefined;
    expect(await h.call('add_to_queue', { uris })).toMatchObject({
      ok: false,
      added: 1,
      not_added: [uriOf(2), uriOf(3)],
    });
  });
});

describe('library', () => {
  it('saves, checks and removes over the 40-item limit', async () => {
    const h = await harness();
    const uris = Array.from({ length: 90 }, (_, i) => uriOf(i));
    expect(await h.call('update_library', { action: 'save', uris })).toMatchObject({ items: 90 });
    expect((await h.call('check_library', { uris })).not_saved).toEqual([]);
    await h.call('update_library', { action: 'remove', uris: uris.slice(0, 50) });
    expect((await h.call('check_library', { uris })).saved).toHaveLength(40);
  });
  it('lists tracks, albums and artists in pages', async () => {
    const h = await harness();
    h.spotify.savedTracks.push(...Array.from({ length: 70 }, (_, i) => trackEntry(i)));
    h.spotify.followed.push(...Array.from({ length: 60 }, (_, i) => `F${i}`));
    const release = h.spotify.addRelease({
      name: 'LP',
      artist: 'Ann',
      type: 'album',
      released: '2001',
      tracks: [trackEntry(1)],
    });
    h.spotify.savedAlbums.push(release.id);
    const tracks = await h.call('get_library', { type: 'tracks', limit: 60 });
    expect(tracks).toMatchObject({ total: 70, next_offset: 60 });
    expect(tracks.items).toHaveLength(60);
    expect((await h.call('get_library', { type: 'tracks', offset: 65 })).items).toHaveLength(5);
    expect((await h.call('get_library', { type: 'albums' })).items[0]).toMatchObject({
      title: 'LP',
      artist: 'Ann',
    });
    const artists = await h.call('get_library', { type: 'artists', limit: 5, offset: 52 });
    expect(artists.items.map((x: any) => x.name)).toEqual(['F52', 'F53', 'F54', 'F55', 'F56']);
  });
  it('reads top items for a range', async () => {
    const h = await harness();
    h.spotify.top.tracks.push(trackEntry(1));
    h.spotify.top.artists.push('Ann');
    expect((await h.call('get_top_items', { range: 'long' })).items).toHaveLength(1);
    expect(h.spotify.requests.at(-1)).toContain('time_range=long_term');
    expect((await h.call('get_top_items', { type: 'artists' })).items[0].name).toBe('Ann');
  });
});
