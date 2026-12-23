import { randomUUID } from 'node:crypto';
import { getDatabase, isDatabaseInitialized } from '../db/database.js';
import type { PlaybackCapability } from '../providers/capabilities.js';
import { normalizeText } from '../music/normalize.js';
import { totalMs } from './normalize.js';
import type { PlaylistTrack } from './types.js';

export type ChapterStyle = 'narrative' | 'balanced';
export type ChapterOptions = {
  targetChapterMinutes?: number;
  minTracks?: number;
  maxTracks?: number;
  chapterCount?: number;
  style?: ChapterStyle;
};
export type Chapter = {
  number: number;
  title: string;
  start_index: number;
  end_index: number;
  track_count: number;
  duration_ms: number;
  metadata?: Record<string, unknown>;
};
export type ChapterSet = {
  id: string;
  playlist_id: string;
  style: ChapterStyle;
  stale: boolean;
  chapters: Chapter[];
};

const titleWords = (track: PlaylistTrack) => normalizeText(track.title).split(' ').filter(Boolean);
const fingerprint = (tracks: PlaylistTrack[]) => tracks.map((track) => track.uri ?? '').join('\n');
function boundaryScore(tracks: PlaylistTrack[], index: number, style: ChapterStyle) {
  const left = tracks[index],
    right = tracks[index + 1];
  if (!left || !right) return 0;
  const window = 4;
  const before = tracks.slice(Math.max(0, index - window + 1), index + 1);
  const after = tracks.slice(index + 1, index + window + 1);
  const beforeArtists = new Set(before.map((track) => track.artistKey));
  const afterArtists = new Set(after.map((track) => track.artistKey));
  const beforeAlbums = new Set(before.map((track) => track.albumKey));
  const afterAlbums = new Set(after.map((track) => track.albumKey));
  const artistChange =
    beforeArtists.size && [...beforeArtists].every((artist) => !afterArtists.has(artist))
      ? 0.34
      : 0;
  const albumChange =
    beforeAlbums.size && [...beforeAlbums].every((album) => !afterAlbums.has(album)) ? 0.24 : 0;
  const titleChange = titleWords(left).some((word) => titleWords(right).includes(word))
    ? -0.08
    : 0.06;
  const durationContrast =
    Math.abs((left.durationMs ?? 0) - (right.durationMs ?? 0)) > 180000 ? 0.08 : 0;
  const localContinuity = before.some((track) =>
    after.some(
      (candidate) =>
        track.artistKey === candidate.artistKey || track.albumKey === candidate.albumKey,
    ),
  )
    ? -0.12
    : 0.08;
  const styleWeight = style === 'balanced' ? 0.7 : 1;
  return Math.max(
    0,
    Math.min(
      1,
      (artistChange + albumChange + titleChange + durationContrast + localContinuity) *
        styleWeight +
        0.12,
    ),
  );
}

/** Named after what is in it: the artists heard most. */
function titleFor(tracks: PlaylistTrack[]) {
  const counts = new Map<string, number>();
  for (const track of tracks)
    if (track.artist) counts.set(track.artist, (counts.get(track.artist) ?? 0) + 1);
  const names = [...counts].sort((x, y) => y[1] - x[1]).map(([name]) => name);
  return names.length
    ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' and others' : '')
    : 'Untitled';
}

export function analyzeChapters(tracks: PlaylistTrack[], options: ChapterOptions = {}) {
  if (!tracks.length) return { chapters: [], boundaries: [], duration_ms: 0 };
  const style = options.style ?? 'narrative';
  const total = totalMs(tracks);
  const minimum = Math.max(1, options.minTracks ?? 2);
  const maximum = Math.max(minimum, options.maxTracks ?? tracks.length);
  const wantedMs = (options.targetChapterMinutes ?? 60) * 60_000;
  const desired = Math.max(
    1,
    Math.min(
      Math.floor(tracks.length / minimum),
      (options.chapterCount ?? Math.round(total / wantedMs)) || 1,
    ),
  );
  // Chapters are measured against the length they can have, not against a fixed hour.
  const target = Math.max(1, options.chapterCount ? total / desired : wantedMs);
  const elapsed = [0];
  for (const track of tracks) elapsed.push(elapsed.at(-1)! + (track.durationMs ?? 0));
  const boundary = tracks.map((_, index) => (index ? boundaryScore(tracks, index - 1, style) : 0));
  const weight = style === 'balanced' ? 1.1 : 0.35;
  // best[count][end]: the best way to divide the first `end` tracks into `count` chapters.
  let previous = new Float64Array(tracks.length + 1).fill(-Infinity);
  previous[0] = 0;
  const from: Int32Array[] = [];
  for (let count = 1; count <= desired; count++) {
    const current = new Float64Array(tracks.length + 1).fill(-Infinity);
    const starts = new Int32Array(tracks.length + 1).fill(-1);
    for (let end = minimum * count; end <= tracks.length; end++)
      for (let start = end - minimum; start >= Math.max(0, end - maximum); start--) {
        const length = elapsed[end]! - elapsed[start]!;
        // Chapters over three times the target never win; stopping here keeps long lists fast.
        if (length > 3 * target && end - start > minimum) break;
        const score =
          previous[start]! + boundary[start]! - (Math.abs(length - target) / target) * weight;
        if (score > current[end]!) {
          current[end] = score;
          starts[end] = start;
        }
      }
    from.push(starts);
    previous = current;
  }
  const starts: number[] = [];
  for (let count = desired, end = tracks.length; count > 0; count--) {
    end = from[count - 1]![end]!;
    if (end < 0) break;
    starts.unshift(end);
  }
  if (starts[0] !== 0) starts.splice(0, starts.length, 0);
  const chapters: Chapter[] = starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1] - 1 : tracks.length - 1;
    return {
      number: index + 1,
      title: titleFor(tracks.slice(start, end + 1)),
      start_index: start,
      end_index: end,
      track_count: end - start + 1,
      duration_ms: totalMs(tracks.slice(start, end + 1)),
      metadata: { boundary_score: start ? boundaryScore(tracks, start - 1, style) : null },
    };
  });
  return {
    chapters,
    boundaries: chapters.slice(1).map((chapter) => ({
      after_index: chapter.start_index - 1,
      score: chapter.metadata?.boundary_score,
      reasons: ['windowed artist/album transition', 'duration-aware partition'],
    })),
    duration_ms: total,
  };
}

export class PlaylistChapterEngine {
  constructor(
    private readonly fetchPlaylist: (
      playlistId: string,
    ) => Promise<{ tracks: PlaylistTrack[]; revision: string | null }>,
  ) {}
  async chapterize(playlistId: string, options: ChapterOptions = {}): Promise<ChapterSet> {
    const fetched = await this.fetchPlaylist(playlistId),
      tracks = fetched.tracks;
    const analyzed = analyzeChapters(tracks, options),
      now = Date.now();
    let id = `chap_${randomUUID()}`;
    if (!isDatabaseInitialized()) throw new Error('state_database_required');
    {
      const db = getDatabase();
      db.prepare(
        'INSERT INTO playlist_chapter_sets (id,playlist_id,playlist_snapshot_id,content_fingerprint,version,style,options_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
      ).run(
        id,
        playlistId,
        fetched.revision,
        fingerprint(tracks),
        1,
        options.style ?? 'narrative',
        JSON.stringify(options),
        now,
        now,
      );
      const insert = db.prepare(
        'INSERT INTO playlist_chapters (id,chapter_set_id,chapter_number,title,summary,start_index,end_index,start_track_id,end_track_id,duration_ms,track_count,metadata_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      );
      for (const chapter of analyzed.chapters)
        insert.run(
          `chapter_${randomUUID()}`,
          id,
          chapter.number,
          chapter.title,
          '',
          chapter.start_index,
          chapter.end_index,
          tracks[chapter.start_index]?.id ?? null,
          tracks[chapter.end_index]?.id ?? null,
          chapter.duration_ms,
          chapter.track_count,
          JSON.stringify(chapter.metadata ?? {}),
        );
    }
    return {
      id,
      playlist_id: playlistId,
      stale: false,
      style: options.style ?? 'narrative',
      chapters: analyzed.chapters,
    };
  }
  async get(playlistId?: string, chapterSetId?: string): Promise<ChapterSet | null> {
    if (!isDatabaseInitialized()) throw new Error('state_database_required');
    const db = getDatabase();
    let set: any;
    if (chapterSetId)
      set = db.prepare('SELECT * FROM playlist_chapter_sets WHERE id=?').get(chapterSetId);
    else if (playlistId)
      set = db
        .prepare(
          'SELECT * FROM playlist_chapter_sets WHERE playlist_id=? ORDER BY updated_at DESC LIMIT 1',
        )
        .get(playlistId);
    else return null;
    if (!set) return null;
    const rows = db
      .prepare('SELECT * FROM playlist_chapters WHERE chapter_set_id=? ORDER BY chapter_number')
      .all(set.id) as any[];
    const currentState = await this.fetchPlaylist(set.playlist_id);
    const currentFingerprint = fingerprint(currentState.tracks);
    return {
      id: set.id,
      playlist_id: set.playlist_id,
      style: set.style,
      stale: currentFingerprint !== set.content_fingerprint,
      chapters: rows.map((row) => ({
        number: row.chapter_number,
        title: row.title,
        start_index: row.start_index,
        end_index: row.end_index,
        track_count: row.track_count,
        duration_ms: row.duration_ms,
      })),
    };
  }
  /**
   * Starts a chapter, or with `resume` returns to the track of the chapter that was
   * reached when JamRelay last looked at playback.
   */
  async play(
    playback: PlaybackCapability,
    playlistId: string,
    chapterNumber: number,
    options: { deviceId?: string; resume?: boolean } = {},
  ) {
    const set = await this.get(playlistId);
    const chapterSetId = set?.id ?? '';
    const chapter = set?.chapters.find((item) => item.number === chapterNumber);
    if (!set || !chapter) throw new Error('chapter_not_found');
    const db = getDatabase();
    const saved = db
      .prepare(
        'SELECT last_track_index i FROM playlist_chapter_progress WHERE playlist_id=? AND chapter_set_id=? AND chapter_number=?',
      )
      .get(set.playlist_id, chapterSetId, chapterNumber) as { i: number } | undefined;
    const index = options.resume && saved ? saved.i : chapter.start_index;
    await playback.controlPlayback('play', {
      device_id: options.deviceId,
      context_uri: `spotify:playlist:${set.playlist_id}`,
      offset: { position: index },
    });
    this.saveProgress(set.playlist_id, chapterSetId, chapterNumber, index);
    return {
      ok: true,
      playlist_id: set.playlist_id,
      chapter: chapter.number,
      title: chapter.title,
      started_at_index: index,
      ends_at_index: chapter.end_index,
      ...(set.stale
        ? { warning: 'The playlist changed since the chapters were made; create them again.' }
        : {}),
      note: 'Playback continues into the next chapter.',
    };
  }
  private saveProgress(playlistId: string, setId: string, chapter: number, index: number) {
    const now = Date.now();
    getDatabase()
      .prepare(
        `INSERT INTO playlist_chapter_progress (playlist_id,chapter_set_id,chapter_number,status,last_track_index,started_at,updated_at)
         VALUES (?,?,?,'in_progress',?,?,?) ON CONFLICT(playlist_id,chapter_set_id,chapter_number)
         DO UPDATE SET status=excluded.status,last_track_index=excluded.last_track_index,updated_at=excluded.updated_at`,
      )
      .run(playlistId, setId, chapter, index, now, now);
  }
  /** Moves the bookmark when a playlist with chapters is playing. */
  async trackProgress(playlistId: string, trackUri: string) {
    if (!isDatabaseInitialized()) return;
    const latest = getDatabase()
      .prepare(
        `SELECT chapter_set_id setId,chapter_number chapter FROM playlist_chapter_progress
         WHERE playlist_id=? ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(playlistId) as { setId: string; chapter: number } | undefined;
    if (!latest) return;
    const set = await this.get(undefined, latest.setId);
    if (!set || set.stale) return;
    const index = (await this.fetchPlaylist(playlistId)).tracks.findIndex(
      (track) => track.uri === trackUri,
    );
    const chapter = set.chapters.find((x) => index >= x.start_index && index <= x.end_index);
    if (chapter) this.saveProgress(playlistId, latest.setId, chapter.number, index);
  }
}
