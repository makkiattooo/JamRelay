import type { MusicCandidate } from '../music/normalize.js';

export type TrackCandidate = MusicCandidate & {
  uri: string;
  duration_ms?: number;
  external_url?: string;
};
