import { describe, expect, it, vi } from 'vitest';
import { getDatabase } from '../src/db/database.js';
import { SpotifyApiError } from '../src/spotify/errors.js';
import { recordPlays } from '../src/taste/history.js';
import { TasteProfile } from '../src/taste/profile.js';
import { artistId, song, trackEntry, uriOf, type Entry } from './fixtures/fake-spotify.js';
import { harness } from './fixtures/harness.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
type Harness = Awaited<ReturnType<typeof harness>>;
const play = (h: Harness, entry: Entry, ago: number) =>
  h.spotify.plays.push({ entry, at: Date.now() - ago });
const refresh = (h: Harness) => h.call('get_taste_profile', { refresh: true });

describe('listening history', () => {
  it('stores real plays once, keeps them across reads and never invents any', async () => {
    const h = await harness();
    expect(await h.call('get_listening_history')).toMatchObject({
      total: 0,
      coverage: { plays: 0 },
    });
    play(h, trackEntry(1), 2 * HOUR);
    play(h, trackEntry(2), HOUR);
    await h.call('get_listening_history');
    const again = await h.call('get_listening_history');
    expect(again.items.map((x: any) => x.title)).toEqual(['Song 2', 'Song 1']);
    expect(again.coverage.plays).toBe(2);
    // Spotify forgets, JamRelay does not.
    h.spotify.plays.length = 0;
    expect((await h.call('get_listening_history')).total).toBe(2);
  });
  it('filters and groups', async () => {
    const h = await harness();
    play(h, song('A', 'Ann', { album: 'One' }), 10 * DAY);
    play(h, song('A', 'Ann', { album: 'One' }), 2 * HOUR);
    play(h, song('B', 'Bob', { album: 'Two' }), HOUR);
    const history = (args: Record<string, unknown>) => h.call('get_listening_history', args);
    expect((await history({ days: 1 })).total).toBe(2);
    expect((await history({ artist: 'ann' })).total).toBe(2);
    expect((await history({ track: 'B' })).total).toBe(1);
    expect(await history({ limit: 1 })).toMatchObject({ next_offset: 1, items: [{ title: 'B' }] });
    expect((await history({ limit: 1, offset: 1 })).items[0].title).toBe('A');
    expect((await history({ group_by: 'track' })).items[0]).toMatchObject({ name: 'A', plays: 2 });
    expect((await history({ group_by: 'artist' })).items[0]).toMatchObject({ name: 'Ann' });
    expect((await history({ group_by: 'album' })).items[0]).toMatchObject({ name: 'One' });
  });
  it('recovers all pages when more than 50 new plays are available', async () => {
    const h = await harness();
    play(h, trackEntry(999), 5 * DAY);
    await h.call('get_listening_history');
    for (let i = 0; i < 60; i++) play(h, trackEntry(i), HOUR + i * 60_000);
    expect((await h.call('get_listening_history')).coverage).toMatchObject({
      plays: 61,
      possible_gaps: 0,
    });
  });
  it('reports suspected loss when paging cannot recover the previous watermark', async () => {
    const h = await harness();
    play(h, trackEntry(999), 5 * DAY);
    await h.call('get_listening_history');
    h.spotify.plays.length = 0;
    for (let i = 0; i < 50; i++) play(h, trackEntry(i), HOUR + i * 60_000);
    const result = await h.call('get_listening_history');
    expect(result.coverage).toMatchObject({
      plays: 51,
      possible_gaps: 1,
      last_scan: { pages: 2, received: 50, rejected: 0, stop_reason: 'exhausted' },
    });
    expect((await h.call('get_listening_history')).coverage.possible_gaps).toBe(1);
  });
  it('does not advance the prior watermark when a later page fails', async () => {
    const h = await harness();
    play(h, trackEntry(999), 5 * DAY);
    await h.call('get_listening_history');
    const cursor = () =>
      (
        getDatabase().prepare("SELECT cursor FROM sync_state WHERE source='history'").get() as {
          cursor: string;
        }
      ).cursor;
    const before = cursor();
    for (let i = 0; i < 60; i++) play(h, trackEntry(i), HOUR + i * 60_000);
    h.spotify.faults.request = (_method, path) =>
      path.includes('recently-played') && path.includes('before=')
        ? new Error('offline')
        : undefined;
    expect((await h.call('get_listening_history')).warning).toContain('offline');
    expect(cursor()).toBe(before);
    h.spotify.faults.request = undefined;
    expect((await h.call('get_listening_history')).coverage.plays).toBe(61);
    expect(cursor()).not.toBe(before);
  });
  it('credits collaborators separately, with stable IDs and primary-only mode', async () => {
    const h = await harness();
    const at = Date.now();
    h.spotify.plays.push(
      { entry: song('One', 'The Weeknd'), at: at - HOUR },
      { entry: song('Two', 'The Weeknd', { with: ['Playboi Carti'] }), at: at - 2 * HOUR },
      { entry: song('Three', 'The Weeknd', { with: ['Future'] }), at: at - 3 * HOUR },
      { entry: song('Four', 'Tyler, The Creator', { with: ['Kali Uchis'] }), at: at - 4 * HOUR },
    );
    const result = await h.call('get_listening_history', { group_by: 'artist' });
    expect(result.items[0]).toMatchObject({
      name: 'The Weeknd',
      plays: 3,
      id: artistId('The Weeknd'),
    });
    expect(result.items.map((row: any) => row.name)).toEqual(
      expect.arrayContaining(['Playboi Carti', 'Future', 'Tyler, The Creator', 'Kali Uchis']),
    );
    expect(result.items).toHaveLength(5);
    expect(
      (await h.call('get_listening_history', { group_by: 'artist', artist_credit: 'primary' }))
        .items,
    ).toHaveLength(2);
  });
  it('groups known recordings across releases without merging unknown versions', async () => {
    const h = await harness();
    play(h, song('Title', 'Ann', { album: 'Single', isrc: 'USABC1234567' }), 3 * HOUR);
    play(h, song('Title', 'Ann', { album: 'Deluxe', isrc: 'USABC1234567' }), 2 * HOUR);
    play(h, song('Title', 'Ann', { album: 'Live', isrc: 'USABC1234568' }), HOUR);
    const result = await h.call('get_listening_history', { group_by: 'track' });
    expect(result.items.map((row: any) => row.plays)).toEqual([2, 1]);
    expect(result.window).toMatchObject({ plays: 3, unique_releases: 3, unique_recordings: 2 });
    expect(
      (await h.call('get_listening_history', { group_by: 'track', track_grouping: 'release' }))
        .items,
    ).toHaveLength(3);
  });
  it('counts exact half-open windows and local calendar days', async () => {
    const h = await harness();
    const start = Date.parse('2026-03-28T23:00:00Z');
    const end = Date.parse('2026-03-29T22:00:00Z');
    for (const at of [start - 1, start, start + HOUR, end - 1, end])
      h.spotify.plays.push({ entry: trackEntry(1), at });
    const result = await h.call('get_listening_history', {
      since: new Date(start).toISOString(),
      until: new Date(end).toISOString(),
      time_zone: 'Europe/Warsaw',
      group_by: 'day',
    });
    expect(result.window.plays).toBe(3);
    expect(result.coverage.plays).toBe(5);
    expect(result.items).toEqual([expect.objectContaining({ name: '2026-03-29', plays: 3 })]);
  });
  it('deduplicates within an account, not across accounts, and excludes non-play events', async () => {
    const h = await harness();
    const track = { id: 'same', name: 'Title', artists: [{ id: 'a', name: 'Ann' }] };
    const plays = [{ track, playedAt: Date.now() - HOUR }];
    const account = (connectionId: string) => ({ provider: 'spotify', connectionId });
    expect(recordPlays(account('spotify-default'), plays)).toBe(1);
    expect(recordPlays(account('other'), plays)).toBe(1);
    expect(recordPlays(account('spotify-default'), plays)).toBe(0);
    getDatabase()
      .prepare(
        "UPDATE listening_events SET event_type='skipped' WHERE connection_id='spotify-default'",
      )
      .run();
    const result = await h.call('get_listening_history', { group_by: 'track' });
    expect(result.coverage.plays).toBe(0);
    expect(result.items).toEqual([]);
  });
  it('coalesces overlapping reads for one connection', async () => {
    const h = await harness();
    play(h, trackEntry(1), HOUR);
    const connection = h.registry();
    const a = h.services.taste.refreshHistory(connection);
    const b = h.services.taste.refreshHistory(connection);
    expect(a).toBe(b);
    await Promise.all([a, b]);
    expect(h.spotify.requests.filter((x) => x.includes('recently-played'))).toHaveLength(1);
  });
  it('still answers from the database when Spotify does not', async () => {
    const h = await harness();
    play(h, trackEntry(1), HOUR);
    await h.call('get_listening_history');
    h.spotify.faults.request = (_method, path) =>
      path.includes('recently-played') ? new Error('offline') : undefined;
    expect(await h.call('get_listening_history')).toMatchObject({
      total: 1,
      warning: expect.stringContaining('offline'),
    });
  });
});

describe('taste profile', () => {
  const setup = async () => {
    const h = await harness();
    const [loved, liked, unknown] = [
      song('Loved', 'Star'),
      song('Liked', 'Star'),
      song('Unknown', 'Nobody'),
    ];
    h.spotify.learn(loved, liked, unknown);
    h.spotify.top.tracks.push(loved, trackEntry(5));
    h.spotify.top.artists.push('Star');
    h.spotify.savedTracks.push(liked);
    h.spotify.followed.push('Star');
    for (let i = 0; i < 5; i++) play(h, loved, (i + 30) * HOUR);
    h.playlist([loved, trackEntry(8)]);
    const report = await refresh(h);
    return { h, report, loved, liked, unknown };
  };
  it('gives different scores to different tracks and says why', async () => {
    const { h, report, loved, liked, unknown } = await setup();
    expect(report.based_on).toEqual({
      history: true,
      top_items: true,
      saved_tracks: true,
      saved_albums: true,
      followed_artists: true,
      playlists: true,
    });
    expect(report.favourite_artists[0]).toMatchObject({ name: 'Star', followed: true });
    const { explained } = await h.call('get_taste_profile', {
      explain: [loved.uri, liked.uri, unknown.uri],
    });
    const [a, b, c] = explained;
    expect(a.score).toBeGreaterThan(b.score);
    expect(b.score).toBeGreaterThan(c.score);
    expect(a.reasons.join()).toMatch(/top tracks.*5 recorded plays/);
    expect(c).toMatchObject({
      score: 0,
      familiarity: 'new',
      reasons: ['nothing observed about this track or artist'],
    });
  });
  it('lets stated preferences change the ranking and removes them again', async () => {
    const { h, loved, liked } = await setup();
    const score = async (uri: string) =>
      (await h.call('get_taste_profile', { explain: [uri] })).explained[0].score;
    const before = await score(liked.uri);
    const set = (preference: string, uri = liked.uri) =>
      h.call('manage_preferences', { action: 'set', uris: [uri], preference });
    await set('like');
    expect(await score(liked.uri)).toBeGreaterThan(before);
    await set('dislike');
    expect(await score(liked.uri)).toBeLessThan(before);
    await h.call('manage_preferences', { action: 'remove', uris: [liked.uri] });
    expect(await score(liked.uri)).toBe(before);
    await set('exclude', `spotify:artist:${artistId('Star')}`);
    expect(await score(loved.uri)).toBe(0);
    expect((await h.call('manage_preferences', { action: 'list' })).items).toHaveLength(1);
  });
  it('works with nothing but reports it, and names what could not be read', async () => {
    const h = await harness();
    h.spotify.faults.request = (_method, path) =>
      path.startsWith('/me/following')
        ? Object.assign(new Error('Insufficient client scope'), { status: 403 })
        : undefined;
    const report = await refresh(h);
    expect(report.not_refreshed.followed_artists.error).toMatch(/Reconnect/);
    expect(report.based_on.followed_artists).toBe(false);
    expect(report.favourite_artists).toEqual([]);
  });
  it('keeps artists whose name contains a comma in one piece', async () => {
    const h = await harness();
    const tyler = song('See You Again', 'Tyler, The Creator', { with: ['Kali Uchis'] });
    h.spotify.learn(tyler);
    for (let i = 0; i < 3; i++) play(h, tyler, (i + 1) * DAY);
    await refresh(h);
    const { explained, favourite_artists } = await h.call('get_taste_profile', {
      explain: [tyler.uri],
    });
    expect(explained[0].reasons.join()).toContain('3 recorded plays');
    expect(favourite_artists[0].name).toBe('Tyler, The Creator');
  });
  it('reads long lists completely and only once a day', async () => {
    const h = await harness();
    h.spotify.savedTracks.push(...Array.from({ length: 120 }, (_, i) => trackEntry(i)));
    h.spotify.followed.push(...Array.from({ length: 70 }, (_, i) => `Followed ${i}`));
    const connection = h.registry();
    await h.services.taste.sync(connection);
    const count = (source: string) =>
      (
        getDatabase()
          .prepare('SELECT COUNT(*) n FROM taste_items WHERE source=?')
          .get(source) as any
      ).n;
    expect(count('saved_tracks')).toBe(120);
    expect(count('followed_artists')).toBe(70);
    h.spotify.requests.length = 0;
    await h.services.taste.sync(connection);
    expect(h.spotify.requests.filter((x) => !x.includes('recently-played'))).toEqual([]);
  });
  it('forgets what is no longer in the library', async () => {
    const h = await harness();
    h.spotify.savedTracks.push(trackEntry(1), trackEntry(2));
    await refresh(h);
    h.spotify.learn(trackEntry(2));
    h.spotify.savedTracks.pop();
    await refresh(h);
    const taste = TasteProfile.load('spotify-default');
    const [one, two] = await h.services.playlists.loadTracks(h.registry(), {
      type: 'tracks',
      ids: [uriOf(1), uriOf(2)],
    });
    expect(taste.familiarity(one!)).toBe('familiar');
    expect(taste.familiarity(two!)).not.toBe('familiar');
  });
});

describe('smart_next', () => {
  const setup = async () => {
    const h = await harness();
    const now = song('Now', 'Current', { released: '1995' });
    const best = song('Best', 'Friend', { released: '1994' });
    const other = song('Other', 'Stranger', { released: '2020' });
    const same = song('Same artist', 'Current', { released: '1995' });
    h.spotify.savedTracks.push(other, same, best);
    h.playlist([now, best]);
    h.spotify.learn(now);
    h.spotify.player.state = { is_playing: true, item: h.spotify.object(now), progress_ms: 1 };
    await refresh(h);
    return { h, best, other };
  };
  it('picks what fits the current track, with short reasons, and changes nothing', async () => {
    const { h } = await setup();
    const result = await h.call('smart_next');
    expect(result.next).toMatchObject({ title: 'Best' });
    expect(result.next.reasons.join()).toContain('next to Current');
    expect(result.after.title).toBe('Now');
    expect(result).not.toHaveProperty('alternatives');
    expect(JSON.stringify(result).length).toBeLessThan(700);
    expect(h.spotify.player.commands).toEqual([]);
    expect((await h.call('smart_next', { alternatives: 2 })).alternatives).toHaveLength(2);
  });
  it('skips recent, queued and excluded tracks', async () => {
    const { h, best, other } = await setup();
    play(h, best, 20 * HOUR);
    expect((await h.call('smart_next')).next.title).not.toBe('Best');
    expect((await h.call('smart_next', { avoid_played_days: 0.5 })).next.title).toBe('Best');
    h.spotify.player.queue.push(best);
    expect((await h.call('smart_next', { avoid_played_days: 0 })).next.title).toBe('Other');
    await h.call('manage_preferences', {
      action: 'set',
      uris: [other.uri],
      preference: 'exclude',
    });
    expect((await h.call('smart_next', { avoid_played_days: 0 })).next.title).toBe('Same artist');
  });
  it('uses the given source and explains when nothing is left', async () => {
    const { h } = await setup();
    const id = h.playlist([trackEntry(3)]);
    const from = { type: 'playlist', ids: [id] };
    expect((await h.call('smart_next', { from })).next.title).toBe('Song 3');
    await h.call('manage_preferences', { action: 'set', uris: [uriOf(3)], preference: 'exclude' });
    expect((await h.call('smart_next', { from })).error.code).toBe('NO_SUGGESTION');
  });
});

describe('building playlists', () => {
  /** 10 familiar tracks by 5 artists and 40 unknown ones by 10 artists, 3 minutes each. */
  const setup = async () => {
    const h = await harness();
    const familiar = Array.from({ length: 10 }, (_, i) =>
      song(`Known ${i}`, `Friend ${i % 5}`, { ms: 180_000 }),
    );
    const fresh = Array.from({ length: 40 }, (_, i) =>
      song(`Fresh ${i}`, `Unknown ${i % 10}`, { ms: 180_000, album: `U${i % 20}` }),
    );
    h.spotify.savedTracks.push(...familiar);
    h.spotify.top.tracks.push(...familiar.slice(0, 4));
    await refresh(h);
    const pool = h.playlist([...familiar, ...fresh]);
    const sources = [{ type: 'playlist', ids: [pool] }];
    const build = async (args: Record<string, unknown>) => {
      const plan = await h.call('plan_playlist_build', { name: 'Mix', sources, ...args });
      if (plan.status !== 'ready') return { plan, names: [] as string[], id: '' };
      const applied = await h.call('apply_plan', { plan_id: plan.plan_id });
      expect(applied).toMatchObject({ ok: true, verified: true });
      return { plan, names: h.spotify.names(applied.playlist_id), id: applied.playlist_id };
    };
    return { h, familiar, build, pool };
  };
  it('reaches the length and the discovery share', async () => {
    const { h, build } = await setup();
    const { plan, names, id } = await build({ minutes: 60, discovery_share: 0.5 });
    expect(names).toHaveLength(20);
    expect(names.filter((x) => x.startsWith('Fresh'))).toHaveLength(10);
    expect(plan.selection).toMatchObject({ picked: 20, familiar: 10, new: 10 });
    expect(h.spotify.details(id)).toMatchObject({ name: 'Mix', public: false });
  });
  it('picks the best liked first, or follows the source', async () => {
    const { build } = await setup();
    const best = (await build({ tracks: 4 })).names;
    expect(best.sort()).toEqual(['Known 0', 'Known 1', 'Known 2', 'Known 3']);
    const { names } = await build({ tracks: 3, rank: 'source', order: 'source' });
    expect(names).toEqual(['Known 0', 'Known 1', 'Known 2']);
  });
  it('respects artist and album limits, gaps and exclusions', async () => {
    const { h, build, familiar } = await setup();
    const artists = (id: string) => h.spotify.entries(id).map((x) => x.artist);
    const { id } = await build({ max_per_artist: 1 });
    expect(new Set(artists(id)).size).toBe(artists(id).length);
    const albums = h.spotify.entries((await build({ max_per_album: 1 })).id).map((x) => x.album);
    expect(albums.filter((x) => x === 'U1')).toHaveLength(1);
    const spaced = artists((await build({ tracks: 15, artist_gap: 3 })).id);
    spaced.forEach((name, i) => expect(spaced.slice(Math.max(0, i - 3), i)).not.toContain(name));
    const exclude = { artists: ['Friend 0'] };
    expect((await build({ exclude })).names).not.toContain('Known 0');
    const other = h.playlist(familiar);
    expect((await build({ exclude_playlists: [other] })).names).toHaveLength(40);
    play(h, familiar[1]!, 2 * DAY);
    await h.call('get_listening_history');
    expect((await build({ avoid_played_days: 7 })).names).not.toContain('Known 1');
    expect((await build({ avoid_played_days: 1 })).names).toContain('Known 1');
  });
  it('drops unwanted versions and duplicate recordings', async () => {
    const { h, build } = await setup();
    const id = h.playlist([
      song('Hit', 'A', { album: 'LP' }),
      song('Hit', 'A', { album: 'Single' }),
      song('Hit (Live)', 'A', { album: 'Tour' }),
    ]);
    const sources = [{ type: 'playlist', ids: [id] }];
    expect((await build({ sources })).names.sort()).toEqual(['Hit', 'Hit (Live)']);
    expect((await build({ sources, exclude_versions: ['live'] })).names).toEqual(['Hit']);
    expect((await build({ sources, dedupe: 'song' })).names).toHaveLength(1);
    expect((await build({ sources, dedupe: 'exact' })).names).toHaveLength(3);
  });
  it('is repeatable, and variety depends on the seed', async () => {
    const { build } = await setup();
    const names = async (args: object) => (await build({ tracks: 15, ...args })).names;
    expect(await names({ seed: 1 })).toEqual(await names({ seed: 2 }));
    expect(await names({ seed: 1, variety: 1 })).toEqual(await names({ seed: 1, variety: 1 }));
    expect(await names({ seed: 1, variety: 1 })).not.toEqual(await names({ seed: 2, variety: 1 }));
  });
  it('says what it could not reach instead of pretending', async () => {
    const { build } = await setup();
    const { plan } = await build({ minutes: 600 });
    expect(plan.constraints).toContainEqual(
      expect.objectContaining({ rule: '600 minutes', satisfied: false }),
    );
    const none = await build({ exclude_versions: ['live'], exclude: { released_to: 2100 } });
    expect(none.plan.status).toBe('ready');
  });
  it('fills presets from what is known and lets parameters win', async () => {
    const { h, build } = await setup();
    const { plan, names } = await build({
      preset: 'favorites',
      sources: undefined,
      tracks: 5,
      max_per_artist: 1,
    });
    expect(names).toHaveLength(5);
    expect(plan.selection.picked).toBe(5);
    const empty = await h.call('plan_playlist_build', { name: 'X' });
    expect(empty.error.code).toBe('OPERATION_INVALID');
  });
});

describe('favourite artists as a source', () => {
  const artists = ['Ann', 'Bob', 'Cid'];
  const setup = async () => {
    const h = await harness();
    h.spotify.top.artists.push(...artists);
    for (const name of artists) {
      h.spotify.savedTracks.push(song(`Saved ${name}`, name));
      for (let i = 0; i < 30; i++)
        h.spotify.addRelease({
          name: `${name} LP ${i}`,
          artist: name,
          type: 'album',
          released: i ? '2015-01-01' : new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10),
          tracks: [song(`${name} ${i}`, name)],
        });
    }
    await refresh(h);
    h.spotify.requests.length = 0;
    const build = (source: object) =>
      h.call('plan_playlist_build', { name: 'Mix', sources: [source], seed: 1 });
    const catalog = () => h.spotify.requests.filter((x) => /\/albums/.test(x));
    return { h, build, catalog };
  };
  it('takes a sample with few requests and keeps it', async () => {
    const { build, catalog } = await setup();
    const plan = await build({ type: 'favorite_artists' });
    expect(plan.status).toBe('ready');
    expect(plan.selection.new).toBeGreaterThan(0);
    expect(catalog().length).toBeLessThanOrEqual(artists.length * 2 + 2);
    const before = catalog().length;
    await build({ type: 'favorite_artists' });
    expect(catalog()).toHaveLength(before);
  });
  it('does without favourite artists when another source has tracks', async () => {
    const h = await harness();
    h.spotify.savedTracks.push(song('Saved', 'Ann'));
    const build = (sources: object[]) => h.call('plan_playlist_build', { name: 'Mix', sources });
    const plan = await build([{ type: 'favorite_artists' }, { type: 'saved_tracks' }]);
    expect(plan.selection.picked).toBe(1);
    expect(plan.warnings.join()).toContain('No favourite artists');
    expect((await build([{ type: 'favorite_artists' }])).error.code).toBe('SOURCE_INVALID');
  });
  it('finds new releases', async () => {
    const { build } = await setup();
    const plan = await build({ type: 'new_releases', days: 30 });
    expect(plan.first_tracks.map((x: any) => x.title).sort()).toEqual(['Ann 0', 'Bob 0', 'Cid 0']);
  });
  it('goes on with known tracks and says so when Spotify refuses', async () => {
    const { h, build } = await setup();
    h.spotify.faults.request = (_method, path) =>
      path.includes('/albums')
        ? new SpotifyApiError(429, 'QUOTA_EXCEEDED', 'quota', 3600)
        : undefined;
    const plan = await build({ type: 'favorite_artists' });
    expect(plan.first_tracks.map((x: any) => x.title).sort()).toEqual([
      'Saved Ann',
      'Saved Bob',
      'Saved Cid',
    ]);
    expect(plan.warnings.join()).toContain('refuses');
  });
});

it('background reads start, repeat and stop cleanly', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const h = await harness();
    play(h, trackEntry(1), HOUR);
    h.services.taste.start(10);
    await vi.advanceTimersByTimeAsync(20);
    await h.services.taste.stop();
    expect(h.spotify.requests.some((x) => x.includes('recently-played'))).toBe(true);
    const reads = h.spotify.requests.length;
    await vi.advanceTimersByTimeAsync(DAY);
    expect(h.spotify.requests).toHaveLength(reads);
  } finally {
    vi.useRealTimers();
  }
});
