import { describe, expect, it } from 'vitest';
import { matchCandidates, sameRecording, type MatchQuery } from '../src/catalog/matching.js';
import { albumKinds, parseTitle } from '../src/music/versions.js';
import { artistId, song, type Entry } from './fixtures/fake-spotify.js';
import { harness } from './fixtures/harness.js';

const candidate = (name: string, artist: string, extra: Record<string, any> = {}) => ({
  id: `${name}/${artist}/${extra.album ?? ''}`,
  name,
  artists: artist.split('|').map((x) => ({ id: x, name: x })),
  album: { name: extra.album ?? 'Album', type: extra.type ?? 'album', release_date: extra.date },
  metadata: { durationMs: extra.ms, isrc: extra.isrc },
});

describe('titles', () => {
  it.each<[string, string, string[]]>([
    ['Halo (Live in Paris)', 'Halo', ['live']],
    ['Live Forever', 'Live Forever', []],
    ['Song - 2011 Remaster - Radio Edit', 'Song', ['radio_edit', 'remaster']],
    ['Blinding Lights (Tiësto Remix)', 'Blinding Lights', ['remix']],
    ['Creep - Acoustic', 'Creep', ['acoustic']],
    ['Demo', 'Demo', []],
    ["All Too Well (Taylor's Version)", 'All Too Well', ['rerecorded']],
    ['(I Can’t Get No) Satisfaction', '(I Can’t Get No) Satisfaction', []],
  ])('%s', (title, base, kinds) => {
    const parsed = parseTitle(title);
    expect(parsed.base).toBe(base);
    expect([...parsed.kinds].sort()).toEqual([...kinds].sort());
  });
  it('finds featured artists in brackets and inline', () => {
    expect(parseTitle('One (feat. Ann & Bob)')).toMatchObject({
      base: 'One',
      featured: ['Ann', 'Bob'],
    });
    expect(parseTitle('One ft. Ann')).toMatchObject({ base: 'One', featured: ['Ann'] });
  });
  it('knows live albums', () => {
    expect(albumKinds('MTV Unplugged')).toContain('live');
    expect(albumKinds('Live at Wembley')).toContain('live');
    expect(albumKinds('Live Through This')).toEqual([]);
  });
});

describe('matching', () => {
  const match = (items: any[], query: MatchQuery) => matchCandidates(items, query);
  it('ignores case, accents, punctuation and notation of guests', () => {
    const result = match([candidate('Déjà Vu (feat. JAY-Z)', 'Beyoncé|JAY-Z')], {
      title: 'deja vu',
      artist: 'Beyonce feat. Jay-Z',
    });
    expect(result.status).toBe('matched');
    expect(match([candidate('Żółć', 'Zażółć')], { title: 'zolc', artist: 'zazolc' }).status).toBe(
      'matched',
    );
  });
  it('never takes the right title by another artist', () => {
    const result = match([candidate('Hello', 'Lionel Richie')], {
      title: 'Hello',
      artist: 'Adele',
    });
    expect(result.status).toBe('unmatched');
  });
  it('prefers the original and honours a wanted version', () => {
    const items = [
      candidate('Halo - Live', 'Beyoncé'),
      candidate('Halo', 'Beyoncé'),
      candidate('Halo (Dave Audé Remix)', 'Beyoncé'),
    ];
    expect(match(items, { title: 'Halo', artist: 'Beyoncé' }).match?.name).toBe('Halo');
    expect(match(items, { title: 'Halo', artist: 'Beyoncé', version: 'live' }).match?.name).toBe(
      'Halo - Live',
    );
    expect(match(items, { title: 'Halo (Remix)', artist: 'Beyoncé' }).match?.name).toContain(
      'Remix',
    );
    const onlyLive = match(items.slice(0, 1), { title: 'Halo', artist: 'Beyoncé' });
    expect(onlyLive.status).not.toBe('matched');
    expect(onlyLive.candidates[0]!.reasons).toContain('is live');
  });
  it('asks when two different recordings fit equally well', () => {
    const two = [
      candidate('Home', 'X', { ms: 100_000, album: 'A' }),
      candidate('Home', 'X', { ms: 200_000, album: 'B' }),
    ];
    expect(match(two, { title: 'Home', artist: 'X' }).status).toBe('ambiguous');
    expect(match(two, { title: 'Home', artist: 'X', album: 'B' }).match?.album?.name).toBe('B');
    expect(match(two, { title: 'Home', artist: 'X', durationMs: 100_500 })).toMatchObject({
      status: 'matched',
      match: { album: { name: 'A' } },
    });
  });
  it('takes the album over the single and the sampler for one recording', () => {
    const items = ['compilation', 'single', 'album'].map((type) =>
      candidate('Home', 'X', { ms: 100_000, type, album: type }),
    );
    expect(match(items, { title: 'Home', artist: 'X' })).toMatchObject({
      status: 'matched',
      match: { album: { type: 'album' } },
    });
  });
  it('trusts an ISRC above everything else', () => {
    const items = [candidate('Home', 'X'), candidate('Dom', 'X', { isrc: 'PLA000000001' })];
    expect(match(items, { title: 'Home', artist: 'X', isrc: 'PL-A00-00-00001' }).match?.name).toBe(
      'Dom',
    );
  });
  it('does not treat unknown lengths as proof of the same recording', () => {
    expect(sameRecording(candidate('A', 'X'), candidate('A', 'X'))).toBe(false);
    expect(
      sameRecording(candidate('A', 'X', { ms: 1000 }), candidate('A', 'X', { ms: 2000 })),
    ).toBe(true);
  });
});

/** An artist with an album, its deluxe edition, a single from it, an EP, a sampler and a guest spot. */
const discography = async () => {
  const h = await harness();
  const track = (name: string, extra: Partial<Entry> = {}) =>
    song(name, 'Muna', { ms: 200_000, ...extra });
  const release = (name: string, type: any, released: string, tracks: Entry[], artist = 'Muna') =>
    h.spotify.addRelease({ name, type, released, tracks, artist });
  const t = (album: string, ...names: string[]) => names.map((name) => track(name, { album }));
  const album = release('First', 'album', '2017-01-01', t('First', 'One', 'Two', 'Three'));
  release('First (Deluxe)', 'album', '2018-01-01', [
    ...t('FirstD', 'One', 'Two', 'Three', 'Bonus'),
    track('One - Live', { album: 'FirstD' }),
  ]);
  release('One', 'single', '2016-10-01', t('Single', 'One'));
  release('Small', 'single', '2020-05-01', t('Small', 'Four', 'Five', 'Six', 'Seven'));
  release('Hits', 'compilation', '2022-01-01', t('Hits', 'One', 'Four'));
  release(
    'Guest',
    'album',
    '2021-01-01',
    [song('Duet', 'Other', { with: ['Muna'] }), song('Solo', 'Other')],
    'Other',
  );
  return { h, album };
};

describe('discography', () => {
  it('sorts releases and folds editions unless asked not to', async () => {
    const { h } = await discography();
    const get = (args: object = {}) => h.call('get_discography', { artist: 'muna', ...args });
    const plain = await get();
    expect(plain).toMatchObject({
      artist: 'Muna',
      counts: { album: 1, ep: 1, single: 1 },
      folded_editions: 1,
    });
    expect(plain.items.map((x: any) => x.title)).toEqual(['Small', 'First', 'One']);
    expect((await get({ all_editions: true })).counts.album).toBe(2);
    expect((await get({ types: ['compilation'] })).items[0].title).toBe('Hits');
    expect((await get({ types: ['appears_on'] })).items[0]).toMatchObject({
      title: 'Guest',
      artist: 'Other',
    });
    expect(await get({ limit: 1 })).toMatchObject({ total: 3, next_offset: 1 });
  });
  it('never takes an artist with a merely similar name', async () => {
    const { h } = await discography();
    const { error } = await h.call('get_discography', { artist: 'Mun' });
    expect(error).toMatchObject({ code: 'ARTIST_NOT_FOUND', details: { candidates: [{}] } });
  });
  it('separates missing recordings from incomplete releases', async () => {
    const { h, album } = await discography();
    h.spotify.savedTracks.push(...album.tracks);
    const report = await h.call('check_collection', { artist: 'Muna' });
    // Three songs from the album; the single is complete because "One" is owned from the album.
    expect(report).toMatchObject({
      compared_with: 'library',
      recordings: { unique: 7, have: 3, missing: 4 },
      releases: { total: 3, complete: 2 },
      incomplete_releases: [{ title: 'Small', have: 0, total: 4 }],
    });
    const all = await h.call('check_collection', { artist: 'Muna', all_editions: true });
    expect(all.recordings.unique).toBe(9);
    const studio = await h.call('check_collection', {
      artist: 'Muna',
      all_editions: true,
      exclude_versions: ['live'],
    });
    expect(studio.recordings.unique).toBe(8);
    const id = h.playlist(album.tracks.slice(0, 1));
    const other = await h.call('check_collection', { artist: 'Muna', playlist_ids: [id] });
    expect(other).toMatchObject({ compared_with: 'playlists', recordings: { have: 1 } });
  });
  it('builds a complete collection without repeating recordings', async () => {
    const { h, album } = await discography();
    const build = async (ids: string[], type: string) => {
      const plan = await h.call('plan_playlist_build', {
        name: 'All Muna',
        sources: [{ type, ids }],
        order: 'release_date',
      });
      const { playlist_id } = await h.call('apply_plan', { plan_id: plan.plan_id });
      return h.spotify.names(playlist_id);
    };
    const everything = await build([artistId('Muna')], 'artist');
    expect(new Set(everything).size).toBe(everything.length);
    expect(everything).toHaveLength(7);
    expect((await build([album.id], 'album')).sort()).toEqual(['One', 'Three', 'Two']);
  });
});

describe('search and lookup', () => {
  it('searches several types, with filters and pages over the ten-per-request limit', async () => {
    const h = await harness();
    h.spotify.learn(
      ...Array.from({ length: 25 }, (_, i) => song(`Tune ${i}`, i % 2 ? 'Ann' : 'Bob')),
    );
    const page = await h.call('search', { query: 'tune', limit: 20 });
    expect(page.tracks.items).toHaveLength(20);
    expect(page.tracks).toMatchObject({ total: 25, next_offset: 20 });
    expect(
      (await h.call('search', { query: 'tune', limit: 20, offset: 20 })).tracks.items,
    ).toHaveLength(5);
    const ann = await h.call('search', { query: 'tune', artist: 'Ann', limit: 50 });
    expect(ann.tracks.total).toBe(12);
    const mixed = await h.call('search', { query: 'ann', types: ['track', 'artist'] });
    expect(mixed.artists.items[0].name).toBe('Ann');
    expect(mixed.best_match.type).toBe('track');
    expect((await h.call('search', {})).error.code).toBe('INVALID_ARGUMENT');
    const full = await h.call('search', { query: 'tune', limit: 1, detail: 'full' });
    expect(full.tracks.items[0]).toHaveProperty('album');
    expect(page.tracks.items[0]).not.toHaveProperty('album');
  });
  it('looks up mixed items in few requests and names what does not exist', async () => {
    const { h, album } = await discography();
    h.spotify.requests.length = 0;
    const result = await h.call('get_catalog_items', {
      uris: [
        ...album.tracks.map((x) => x.uri),
        `spotify:album:${album.id}`,
        `spotify:artist:${artistId('Muna')}`,
        `spotify:track:${'0'.repeat(22)}`,
      ],
    });
    expect(result.items.map((x: any) => x.type)).toEqual([
      'track',
      'track',
      'track',
      'album',
      'artist',
    ]);
    expect(result.not_found).toEqual([`spotify:track:${'0'.repeat(22)}`]);
    expect(h.spotify.requests).toHaveLength(3);
    const tracks = await h.call('get_catalog_items', {
      uris: [`spotify:album:${album.id}`],
      include_tracks: true,
    });
    expect(tracks.items[0].track_list).toHaveLength(3);
  });
  it('resolves many titles at once, remembers answers and accepts a choice', async () => {
    const h = await harness();
    h.spotify.learn(
      song('Alpha', 'Ann'),
      song('Beta', 'Bob', { ms: 100_000, album: 'X' }),
      song('Beta', 'Bob', { ms: 200_000, album: 'Y' }),
    );
    const tracks = [
      { title: 'alpha', artist: 'ANN' },
      { title: 'Beta', artist: 'Bob' },
      { title: 'Gamma', artist: 'Nobody' },
      { title: 'alpha', artist: 'ANN' },
    ];
    const result = await h.call('resolve_tracks', { tracks });
    expect(result).toMatchObject({ matched: 2, requested: 4 });
    expect(result.items.map((x: any) => x.status)).toEqual([
      'matched',
      'ambiguous',
      'unmatched',
      'matched',
    ]);
    expect(result.items[0]).toMatchObject({ confidence: expect.any(Number) });
    expect(result.items[1].alternatives).toHaveLength(2);
    const searches = () => h.spotify.requests.filter((x) => x.includes('/search')).length;
    const before = searches();
    await h.call('resolve_tracks', { tracks: tracks.slice(0, 1) });
    expect(searches()).toBe(before);
    await h.call('resolve_tracks', { tracks: tracks.slice(0, 1), fresh: true });
    expect(searches()).toBeGreaterThan(before);
    const { uri } = result.items[1].alternatives[1];
    await h.call('remember_track', { track: uri, title: 'Beta', artist: 'Bob' });
    expect((await h.call('resolve_tracks', { tracks: tracks.slice(1, 2) })).items[0].uri).toBe(uri);
    const wrong = await h.call('remember_track', { track: uri, title: 'Alpha', artist: 'Ann' });
    expect(wrong.error).toBeDefined();
  });
});
