import { parseTitle } from './versions.js';

export type MusicArtist = {
  id?: string;
  name: string;
};

export type MusicAlbum = {
  id?: string;
  name: string;
  release_date?: string;
  type?: string;
};

/** Provider-neutral candidate shape used by catalog matching. */
export type MusicCandidate = {
  id: string;
  name: string;
  artists: MusicArtist[];
  album?: MusicAlbum;
  metadata?: Record<string, unknown>;
};

// Letters that Unicode decomposition leaves alone but listeners type without the mark.
const FOLD: Record<string, string> = {
  ł: 'l',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ı: 'i',
};

export function normalizeText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[łøđðþßæœı]/g, (letter) => FOLD[letter]!)
    .replace(/\s*\((?:feat\.?|ft\.?|featuring)\s+[^)]*\)/g, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/, '')
    .replace(/['’`´]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** The song name for comparing recordings: no version notes, no featured artists. */
export const normalizeTitle = (value: string): string => {
  const parsed = normalizeText(parseTitle(value).base);
  // Titles made only of symbols still need an identity.
  return parsed || value.trim().toLocaleLowerCase('en');
};
