import type { VersionKind } from '../music/versions.js';

/** One playlist entry. Every rule, ranking and write works on this shape. */
export type PlaylistTrack = {
  /** Identifies the entry for writing: its URI, or a placeholder for entries that cannot be re-added. */
  key: string;
  uri: string | null;
  id: string | null;
  title: string;
  titleKey: string;
  artists: Array<{ id?: string; name: string }>;
  /** First credited artist. Per-artist rules count this one. */
  artist: string;
  artistKey: string;
  album: string;
  albumId: string | null;
  albumKey: string;
  albumType: string | null;
  releaseDate: string | null;
  durationMs: number | null;
  explicit: boolean | null;
  isrc: string | null;
  addedAt: number | null;
  /** Live, remix, remaster and similar, read from the title and album. */
  kinds: VersionKind[];
  /** Same song by the same artist in the same kind of performance. */
  recordingKey: string;
  /** False for local files, episodes and removed tracks: they can be moved but not re-added. */
  writable: boolean;
  /** Position in the playlist that was read; null for tracks added by an operation. */
  position: number | null;
};
