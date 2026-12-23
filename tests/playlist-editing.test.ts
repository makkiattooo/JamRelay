import { describe, expect, it } from 'vitest';
import { harness } from './fixtures/harness.js';
import { artistId, song, trackEntry, uriOf, type Entry } from './fixtures/fake-spotify.js';

const many = (count: number) => Array.from({ length: count }, (_, i) => trackEntry(i));
const sorted = (values: string[]) => [...values].sort();
/** a1 a2 b1 … : several tracks per artist, named after both. */
const by = (pattern: string) =>
  pattern.split(' ').map((name) => song(name, `Band ${name[0]}`, { album: `LP ${name[0]}` }));

describe('duplicates', () => {
  const versions = (): Entry[] => [
    song('Halo', 'Beyoncé', { album: 'Best Of', albumType: 'compilation' }),
    song('Halo - Live in Paris', 'Beyoncé', { album: 'Live in Paris' }),
    song('Halo', 'Beyonce', { album: 'I Am' }),
    song('Halo (Remastered 2015)', 'Beyoncé', { album: 'I Am (Deluxe)' }),
  ];
  it('exact removes only the same track', async () => {
    const h = await harness();
    const id = h.playlist([...many(3), trackEntry(1)]);
    const { names } = await h.edit(id, [{ op: 'dedupe', match: 'exact' }]);
    expect(names).toEqual(['Song 0', 'Song 1', 'Song 2']);
    const other = h.playlist(versions());
    expect((await h.edit(other, [{ op: 'dedupe', match: 'exact' }])).plan.status).toBe(
      'no_changes',
    );
  });
  it('recording joins releases of one performance but keeps the live one', async () => {
    const h = await harness();
    const id = h.playlist(versions());
    const { names } = await h.edit(id, [{ op: 'dedupe', match: 'recording' }]);
    expect(names).toEqual(['Halo', 'Halo - Live in Paris']);
  });
  it('song joins every version, and keep decides which one stays', async () => {
    const h = await harness();
    const keep = async (value: string) => {
      const id = h.playlist(versions());
      await h.edit(id, [{ op: 'dedupe', match: 'song', keep: value }]);
      return h.spotify.entries(id).map((x) => x.album);
    };
    expect(await keep('first')).toEqual(['Best Of']);
    expect(await keep('last')).toEqual(['I Am (Deluxe)']);
    expect(await keep('best')).toEqual(['I Am']);
  });
  it('treats an equal ISRC as the same recording', async () => {
    const h = await harness();
    const id = h.playlist([
      song('One', 'X', { isrc: 'AA1' }),
      song('Uno', 'X', { isrc: 'AA1' }),
      song('Two', 'X', { isrc: 'AA2' }),
    ]);
    expect((await h.edit(id, [{ op: 'dedupe' }])).names).toEqual(['One', 'Two']);
  });
});

describe('selecting with where', () => {
  const pool = () => [
    song('Plain', 'Ann', { released: '1994-01-01', ms: 120_000, addedAt: '2020-05-01T10:00:00Z' }),
    song('Loud (Live)', 'Bob', { released: '2005', ms: 300_000, explicit: true }),
    song('Mix (Tiësto Remix)', 'Cid', { released: '2020-02-02', with: ['Ann'], album: 'Mixes' }),
    song('Undated', 'Dan', {}),
  ];
  it.each<[string, Record<string, unknown>, string[]]>([
    ['artist name, any credit', { artists: ['ann'] }, ['Plain', 'Mix (Tiësto Remix)']],
    ['artist URI', { artists: [`spotify:artist:${artistId('Bob')}`] }, ['Loud (Live)']],
    ['album', { albums: ['mixes'] }, ['Mix (Tiësto Remix)']],
    ['title', { title_contains: 'PLAIN' }, ['Plain']],
    ['version', { versions: ['live', 'remix'] }, ['Loud (Live)', 'Mix (Tiësto Remix)']],
    ['explicit', { explicit: true }, ['Loud (Live)']],
    ['length', { longer_than_minutes: 4 }, ['Loud (Live)']],
    ['short', { shorter_than_minutes: 3 }, ['Plain']],
    [
      'from year, unknown dates never match',
      { released_from: 2005 },
      ['Loud (Live)', 'Mix (Tiësto Remix)'],
    ],
    ['until year', { released_to: 2004 }, ['Plain']],
    ['added before', { added_before: '2020-05-02' }, ['Plain']],
    [
      'added after',
      { added_after: '2020-05-01' },
      ['Loud (Live)', 'Mix (Tiësto Remix)', 'Undated'],
    ],
    ['all conditions together', { artists: ['Ann'], released_to: 2000 }, ['Plain']],
  ])('keep by %s', async (_label, where, expected) => {
    const h = await harness();
    const id = h.playlist(pool());
    expect((await h.edit(id, [{ op: 'keep', where }])).names).toEqual(expected);
    const rest = h.playlist(pool());
    expect((await h.edit(rest, [{ op: 'remove', where }])).names).toEqual(
      pool()
        .map((x) => x.name)
        .filter((name) => !expected.includes(name)),
    );
  });
  it('refuses an empty condition and unknown fields instead of matching everything', async () => {
    const h = await harness();
    const id = h.playlist(many(3));
    const plan = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'remove', where: {} }],
    });
    expect(plan.error.code).toBe('OPERATION_INVALID');
    await expect(
      h.call('plan_playlist_edit', {
        playlist_id: id,
        operations: [{ op: 'remove', where: { mood: 'sad' } }],
      }),
    ).rejects.toThrow();
  });
});

describe('order', () => {
  it('spaces artists and keeps the given beginning and end', async () => {
    const h = await harness();
    const id = h.playlist(by('a1 a2 a3 b1 b2 c1 c2 d1'));
    const { names, plan } = await h.edit(id, [
      { op: 'space', artist_gap: 1, keep_first: 1, keep_last: 1 },
    ]);
    expect(names[0]).toBe('a1');
    expect(names.at(-1)).toBe('d1');
    for (let i = 1; i < names.length; i++) expect(names[i]![0]).not.toBe(names[i - 1]![0]);
    expect(plan.constraints[0]).toMatchObject({ satisfied: true });
  });
  it('spaces albums separately from artists', async () => {
    const h = await harness();
    const album = (name: string, artist: string, lp: string) => song(name, artist, { album: lp });
    const id = h.playlist([
      album('1', 'A', 'Sampler'),
      album('2', 'B', 'Sampler'),
      album('3', 'C', 'Other'),
      album('4', 'D', 'Third'),
    ]);
    // An album is identified with its artist, so give both tracks the same one.
    const same = h.playlist([album('1', 'A', 'X'), album('2', 'A', 'X'), album('3', 'A', 'Y')]);
    expect((await h.edit(id, [{ op: 'space', artist_gap: 1 }])).plan.status).toBe('no_changes');
    expect((await h.edit(same, [{ op: 'space', artist_gap: 0, album_gap: 1 }])).names).toEqual([
      '1',
      '3',
      '2',
    ]);
  });
  it('reports an impossible gap, and strict refuses to write it', async () => {
    const h = await harness();
    const id = h.playlist(by('a1 a2 a3 b1'));
    const soft = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'space', artist_gap: 2 }],
    });
    expect(soft.status).toBe('ready');
    expect(soft.constraints[0]).toMatchObject({ satisfied: false, strict: false });
    const strict = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'space', artist_gap: 2, strict: true }],
    });
    expect(strict.status).toBe('blocked');
    const applied = await h.call('apply_plan', { plan_id: strict.plan_id });
    expect(applied.error.code).toBe('PLAN_BLOCKED');
    expect(h.spotify.writes).toEqual([]);
  });
  it('repeats a shuffle with the same seed and reports the seed it used', async () => {
    const h = await harness();
    const run = async (seed?: number) => {
      const id = h.playlist(many(30));
      const { plan, names } = await h.edit(id, [
        { op: 'shuffle', ...(seed === undefined ? {} : { seed }) },
      ]);
      return { names, plan };
    };
    const first = await run(7);
    expect((await run(7)).names).toEqual(first.names);
    expect((await run(8)).names).not.toEqual(first.names);
    const free = await run();
    const id = h.playlist(many(30));
    const again = await h.edit(id, [{ op: 'shuffle' }], { seed: free.plan.seed });
    expect(again.names).toEqual(free.names);
  });
  it('sorts by every field in both directions', async () => {
    const h = await harness();
    const list = [
      song('B', 'Ann', { released: '2001', ms: 3000, album: 'Z', addedAt: '2021-01-01T00:00:00Z' }),
      song('C', 'Bob', { released: '1999', ms: 1000, album: 'Y', addedAt: '2023-01-01T00:00:00Z' }),
      song('A', 'Cid', { released: '2010', ms: 2000, album: 'X', addedAt: '2022-01-01T00:00:00Z' }),
    ];
    const run = async (by: string, direction?: string) => {
      const id = h.playlist(list);
      await h.edit(id, [{ op: 'sort', by, ...(direction ? { direction } : {}) }]);
      return h.spotify.names(id).join('');
    };
    expect(await run('title', 'asc')).toBe('ABC');
    expect(await run('title', 'desc')).toBe('CBA');
    expect(await run('artist', 'desc')).toBe('ACB');
    expect(await run('release_date', 'asc')).toBe('CBA');
    expect(await run('duration', 'asc')).toBe('CAB');
    expect(await run('added_at', 'desc')).toBe('CAB');
    expect(await run('album', 'asc')).toBe('ACB');
  });
  it('keeps a ranking when spacing follows it, and lets later operations win', async () => {
    const h = await harness();
    const id = h.playlist(by('b2 a1 b1 a2'));
    expect(
      (
        await h.edit(id, [
          { op: 'sort', by: 'title', direction: 'asc' },
          { op: 'space', artist_gap: 1 },
        ])
      ).names,
    ).toEqual(['a1', 'b1', 'a2', 'b2']);
    const other = h.playlist(by('b2 a1 b1 a2'));
    expect(
      (
        await h.edit(other, [
          { op: 'space', artist_gap: 1 },
          { op: 'sort', by: 'title', direction: 'asc' },
        ])
      ).names,
    ).toEqual(['a1', 'a2', 'b1', 'b2']);
  });
  it('moves by condition and by position', async () => {
    const h = await harness();
    const start = () => h.playlist(by('a1 b1 a2 c1 d1'));
    const move = (to: unknown) => [{ op: 'move', where: { artists: ['Band a'] }, to }];
    expect((await h.edit(start(), move('end'))).names).toEqual(['b1', 'c1', 'd1', 'a1', 'a2']);
    expect((await h.edit(start(), move(1))).names).toEqual(['b1', 'a1', 'a2', 'c1', 'd1']);
    expect((await h.edit(start(), [{ op: 'move_range', from: 0, count: 2, to: 3 }])).names).toEqual(
      ['a2', 'c1', 'd1', 'a1', 'b1'],
    );
  });
});

describe('limits and length', () => {
  it('limits per artist, per album and by share', async () => {
    const h = await harness();
    const names = async (operation: Record<string, unknown>) =>
      (await h.edit(h.playlist(by('a1 a2 a3 a4 b1 c1')), [{ op: 'limit', ...operation }])).names;
    expect(await names({ max_per_artist: 2 })).toEqual(['a1', 'a2', 'b1', 'c1']);
    expect(await names({ max_per_album: 1 })).toEqual(['a1', 'b1', 'c1']);
    expect(await names({ max_artist_share: 0.5 })).toEqual(['a1', 'a2', 'b1', 'c1']);
  });
  it('says so when a share cannot be reached', async () => {
    const h = await harness();
    const id = h.playlist(by('a1 a2'));
    const plan = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'limit', max_artist_share: 0.2 }],
    });
    expect(JSON.stringify(plan)).toMatch(/"satisfied":false|error/);
  });
  it('trims to a length or a count from the chosen side', async () => {
    const h = await harness();
    const id = () => h.playlist(many(10).map((x) => ({ ...x, ms: 180_000 })));
    expect((await h.edit(id(), [{ op: 'trim', max_minutes: 9 }])).names).toHaveLength(3);
    expect((await h.edit(id(), [{ op: 'trim', max_tracks: 2 }])).names).toEqual([
      'Song 0',
      'Song 1',
    ]);
    expect((await h.edit(id(), [{ op: 'trim', max_tracks: 2, drop: 'first' }])).names).toEqual([
      'Song 8',
      'Song 9',
    ]);
  });
  it('extends from a source without repeating tracks', async () => {
    const h = await harness();
    const source = h.playlist(many(20));
    const id = h.playlist(many(5));
    const { names } = await h.edit(id, [
      { op: 'extend', to_tracks: 12, from: { type: 'playlist', ids: [source] } },
    ]);
    expect(names).toHaveLength(12);
    expect(new Set(names).size).toBe(12);
    expect(names.slice(0, 5)).toEqual(many(5).map((x) => x.name));
  });
  it('refreshes the requested share', async () => {
    const h = await harness();
    const source = h.playlist(Array.from({ length: 30 }, (_, i) => trackEntry(100 + i)));
    const id = h.playlist(many(20));
    const { names, plan } = await h.edit(id, [
      {
        op: 'refresh',
        share: 0.2,
        replace: 'random',
        seed: 3,
        from: { type: 'playlist', ids: [source] },
      },
    ]);
    expect(names).toHaveLength(20);
    expect(plan.changes).toMatchObject({ added: 4, removed: 4 });
  });
  it('refuses to empty a playlist unless that is asked for', async () => {
    const h = await harness();
    const id = h.playlist(by('a1 a2'));
    const operations = [{ op: 'remove', where: { artists: ['Band a'] } }];
    const refused = await h.call('plan_playlist_edit', { playlist_id: id, operations });
    expect(refused.error).toBeDefined();
    await h.edit(id, operations, { allow_empty: true });
    expect(h.spotify.names(id)).toEqual([]);
  });
});

describe('adding and combining', () => {
  it('adds at a place and skips or repeats existing tracks', async () => {
    const h = await harness();
    const from = { type: 'tracks', ids: [uriOf(1), uriOf(50)] };
    h.spotify.learn(trackEntry(50));
    const add = async (extra: Record<string, unknown>) =>
      (await h.edit(h.playlist(many(3)), [{ op: 'add', from, ...extra }])).names;
    expect(await add({ at: 'start' })).toEqual(['Song 50', 'Song 0', 'Song 1', 'Song 2']);
    expect(await add({ at: 1, skip_existing: false })).toEqual([
      'Song 0',
      'Song 1',
      'Song 50',
      'Song 1',
      'Song 2',
    ]);
    expect(await add({ skip_existing: false, max_tracks: 1 })).toEqual([
      'Song 0',
      'Song 1',
      'Song 2',
      'Song 1',
    ]);
  });
  it('merges playlists into a copy and leaves the sources alone', async () => {
    const h = await harness();
    const a = h.playlist(many(3));
    const b = h.playlist([trackEntry(2), trackEntry(3)]);
    const plan = await h.call('plan_playlist_edit', {
      playlist_id: a,
      operations: [{ op: 'add', from: { type: 'playlist', ids: [b] } }],
      copy_to: { name: 'Merged' },
    });
    expect(plan.creates).toBe('Merged');
    const applied = await h.call('apply_plan', { plan_id: plan.plan_id });
    expect(h.spotify.names(applied.playlist_id)).toEqual(['Song 0', 'Song 1', 'Song 2', 'Song 3']);
    expect(h.spotify.names(a)).toHaveLength(3);
    expect(h.spotify.details(applied.playlist_id)).toMatchObject({ name: 'Merged', public: false });
  });
  it('splits into balanced parts and into consecutive parts', async () => {
    const h = await harness();
    const id = h.playlist(by('a1 a2 b1 b2 c1 c2'));
    const run = async (mode: string) => {
      const { plans } = await h.call('plan_playlist_split', {
        playlist_id: id,
        names: ['One', 'Two'],
        by: mode,
      });
      const parts = [];
      for (const plan of plans) {
        const { playlist_id } = await h.call('apply_plan', { plan_id: plan.plan_id });
        parts.push(h.spotify.names(playlist_id));
      }
      return parts;
    };
    expect(await run('order')).toEqual([
      ['a1', 'a2', 'b1'],
      ['b2', 'c1', 'c2'],
    ]);
    const balanced = await run('balanced');
    for (const part of balanced) expect(new Set(part.map((x) => x[0])).size).toBe(3);
    expect(sorted(balanced.flat())).toEqual(sorted(h.spotify.names(id)));
    expect(h.spotify.names(id)).toHaveLength(6);
  });
  it('refuses parameters a source does not use', async () => {
    const h = await harness();
    const id = h.playlist(many(2));
    const plan = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'add', from: { type: 'saved_tracks', days: 5 } }],
    });
    expect(plan.error).toMatchObject({ code: 'SOURCE_INVALID' });
  });
});

describe('recipes', () => {
  it('saves checked operations and really applies them', async () => {
    const h = await harness();
    const saved = await h.call('manage_recipes', {
      action: 'save',
      name: 'Tidy',
      operations: [
        { op: 'dedupe', match: 'exact' },
        { op: 'limit', max_per_artist: 1 },
      ],
    });
    expect(saved.ok).toBe(true);
    const id = h.playlist([...by('a1 a2 b1'), ...by('b1')]);
    const plan = await h.call('plan_playlist_edit', { playlist_id: id, recipe: 'Tidy' });
    await h.call('apply_plan', { plan_id: plan.plan_id });
    expect(h.spotify.names(id)).toEqual(['a1', 'b1']);
    const bad = await h.call('manage_recipes', {
      action: 'save',
      name: 'Bad',
      operations: [{ op: 'make_it_nice' }],
    });
    expect(bad.error.code).toBe('INVALID_ARGUMENT');
    expect((await h.call('manage_recipes', { action: 'list' })).items).toHaveLength(1);
    await h.call('manage_recipes', { action: 'delete', name: 'Tidy' });
    expect((await h.call('manage_recipes', { action: 'get', name: 'Tidy' })).error).toBeDefined();
  });
});

describe('writing', () => {
  it.each([1, 20, 101, 250, 1203])('a shuffle keeps all of %i tracks', async (count) => {
    const h = await harness();
    const id = h.playlist(many(count));
    const before = h.spotify.uris(id);
    const { applied } = await h.edit(id, [{ op: 'shuffle', seed: 3 }]);
    if (applied) expect(applied.verified).toBe(true);
    expect(sorted(h.spotify.uris(id))).toEqual(sorted(before));
  });
  it('restores the original when a later request fails, and says so', async () => {
    const h = await harness();
    const id = h.playlist(many(250));
    const before = h.spotify.uris(id);
    h.spotify.faults.write = (_method, call) => call === 2;
    const { applied } = await h.edit(id, [{ op: 'shuffle', seed: 3 }]);
    expect(applied).toMatchObject({ ok: false, failure: { restored: true } });
    expect(h.spotify.uris(id)).toEqual(before);
  });
  it('explains recovery when restoring fails too, and the saved version brings it back', async () => {
    const h = await harness();
    const id = h.playlist(many(150));
    const before = h.spotify.uris(id);
    h.spotify.faults.write = (_method, call) => call >= 2;
    const { applied } = await h.edit(id, [{ op: 'shuffle', seed: 3 }]);
    expect(applied.failure.restored).toBe(false);
    expect(applied.failure.recovery).toContain(applied.undo_version_id);
    h.spotify.faults.write = undefined;
    const plan = await h.call('plan_playlist_restore', {
      playlist_id: id,
      version_id: applied.undo_version_id,
    });
    await h.call('apply_plan', { plan_id: plan.plan_id });
    expect(h.spotify.uris(id)).toEqual(before);
  });
  it.each<[string, Partial<Entry>]>([
    ['local file', { uri: 'spotify:local:a:b:c:1', local: true }],
    ['episode', { uri: `spotify:episode:${'e'.repeat(22)}`, type: 'episode' }],
  ])('moves around a %s without losing it', async (_label, extra) => {
    const h = await harness();
    const id = h.playlist([
      ...many(3),
      { name: 'x', artist: 'y', type: 'track', uri: '', ...extra },
    ]);
    const before = h.spotify.uris(id);
    await h.edit(id, [{ op: 'move_range', from: 0, to: 2 }]);
    expect(sorted(h.spotify.uris(id))).toEqual(sorted(before));
    expect(h.spotify.uris(id)).not.toEqual(before);
  });
  it('refuses a plan when the playlist changed after the preview', async () => {
    const h = await harness();
    const id = h.playlist(many(30));
    const plan = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'shuffle', seed: 1 }],
    });
    h.spotify.set(id, many(35));
    const applied = await h.call('apply_plan', { plan_id: plan.plan_id });
    expect(applied.error.code).toBe('PLAYLIST_CHANGED');
    expect(h.spotify.uris(id)).toHaveLength(35);
    expect(h.spotify.writes).toEqual([]);
  });
  it('applies a plan once, whatever happens at the same time', async () => {
    const h = await harness();
    const id = h.playlist(many(5));
    const plan = await h.call('plan_playlist_edit', {
      playlist_id: id,
      operations: [{ op: 'trim', max_tracks: 3 }],
    });
    const results = await Promise.all([
      h.call('apply_plan', { plan_id: plan.plan_id }),
      h.call('apply_plan', { plan_id: plan.plan_id }),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    const writes = h.spotify.writes.length;
    expect(await h.call('apply_plan', { plan_id: plan.plan_id })).toMatchObject({
      ok: true,
      already_applied: true,
    });
    expect(h.spotify.writes).toHaveLength(writes);
  });
});

describe('versions', () => {
  it('undoes the last change and can undo the undo', async () => {
    const h = await harness();
    const id = h.playlist(many(4));
    await h.edit(id, [{ op: 'trim', max_tracks: 2 }]);
    const undo = async () => {
      const plan = await h.call('plan_playlist_restore', { playlist_id: id });
      await h.call('apply_plan', { plan_id: plan.plan_id });
      return h.spotify.names(id).length;
    };
    expect(await undo()).toBe(4);
    expect(await undo()).toBe(2);
  });
  it('lists versions, notices changes made elsewhere and compares with a version', async () => {
    const h = await harness();
    const id = h.playlist(many(4));
    const saved = await h.call('save_playlist_version', { playlist_id: id, note: 'before party' });
    const list = () => h.call('get_playlist_versions', { playlist_id: id });
    expect(await list()).toMatchObject({
      total: 1,
      items: [{ version_id: saved.version_id, tracks: 4, reason: 'before party' }],
      changed_since_latest_version: false,
    });
    h.spotify.set(id, [...many(3), trackEntry(9)]);
    // The other app's change is only seen once the cached revision is read again.
    expect((await list()).changed_since_latest_version).toBe(true);
    const diff = await h.call('compare_playlists', { a: saved.version_id, b: id });
    expect(diff).toMatchObject({ shared: 3, only_a: { total: 1 }, only_b: { total: 1 } });
    const plan = await h.call('plan_playlist_restore', {
      playlist_id: id,
      version_id: saved.version_id,
    });
    await h.call('apply_plan', { plan_id: plan.plan_id });
    expect(h.spotify.names(id)).toEqual(many(4).map((x) => x.name));
  });
  it('does not restore a version of another playlist', async () => {
    const h = await harness();
    const [a, b] = [h.playlist(many(2)), h.playlist(many(3))];
    const { version_id } = await h.call('save_playlist_version', { playlist_id: a });
    const plan = await h.call('plan_playlist_restore', { playlist_id: b, version_id });
    expect(plan.error.code).toMatch(/VERSION_TARGET_MISMATCH/i);
  });
  it('counts duplicates one by one when comparing', async () => {
    const h = await harness();
    const a = h.playlist([trackEntry(1), trackEntry(1), trackEntry(2)]);
    const b = h.playlist([trackEntry(1), trackEntry(2)]);
    expect(await h.call('compare_playlists', { a, b })).toMatchObject({
      shared: 2,
      only_a: { total: 1 },
      only_b: { total: 0 },
    });
  });
});

describe('analysis', () => {
  it('reports facts and only the asked sections', async () => {
    const h = await harness();
    const id = h.playlist([...by('a1 a2 b1'), ...by('a1'), song('c1 (Live)', 'Band c')]);
    const plain = await h.call('analyze_playlist', { playlist_id: id });
    expect(plain).toMatchObject({
      tracks: 5,
      artists: 3,
      exact_duplicates: 1,
      same_recording_duplicates: 1,
      artist_repeats_too_close: 1,
      top_artists: [{ name: 'Band a', tracks: 3 }, {}, {}],
    });
    expect(plain).not.toHaveProperty('duplicates');
    const full = await h.call('analyze_playlist', {
      playlist_id: id,
      sections: ['duplicates', 'spacing', 'versions', 'taste'],
      artist_gap: 2,
    });
    expect(full.duplicates[0].others[0].position).toBe(3);
    expect(full.spacing.positions).toEqual([1, 3]);
    expect(full.versions).toEqual([{ version: 'live', tracks: 1 }]);
    expect(full.taste.new).toBeGreaterThan(0);
  });
  it('handles an empty playlist', async () => {
    const h = await harness();
    const id = h.playlist([]);
    expect(await h.call('analyze_playlist', { playlist_id: id })).toMatchObject({
      tracks: 0,
      largest_artist_share: 0,
    });
  });
});
