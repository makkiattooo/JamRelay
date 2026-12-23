/**
 * What a title says about the recording. Qualifiers count only where catalogs put them:
 * in brackets or after a spaced dash. "Live Forever" is a song name, "Song (Live)" is not.
 */
export const VERSION_KINDS = [
  'live',
  'acoustic',
  'remix',
  'instrumental',
  'demo',
  'radio_edit',
  'extended',
  'sped_up',
  'slowed',
  'cover',
  'rerecorded',
  'remaster',
  'deluxe',
  'mono',
] as const;
export type VersionKind = (typeof VERSION_KINDS)[number];

/** Kinds that name the same performance in other packaging. */
export const PACKAGING_KINDS: ReadonlySet<VersionKind> = new Set(['remaster', 'deluxe', 'mono']);

const PATTERNS: Array<[VersionKind, RegExp]> = [
  ['live', /\blive\b|\bunplugged\b|\bin concert\b|\bna żywo\b|\ben vivo\b/i],
  ['acoustic', /\bacoustic\b|\bunplugged\b|\bstripped\b|\bakust/i],
  [
    'remix',
    /\bremix(?:ed)?\b|\brmx\b|\bbootleg\b|\brework\b|\bvip mix\b|\bclub mix\b|\bdub mix\b/i,
  ],
  ['instrumental', /\binstrumental\b|\bkaraoke\b/i],
  ['demo', /\bdemo\b|\bearly version\b|\brough mix\b/i],
  ['radio_edit', /\bradio (?:edit|mix|version)\b|\bsingle (?:edit|version)\b|\bshort version\b/i],
  ['extended', /\bextended\b|\b(?:12|7)["”″]? (?:mix|version)\b|\blong version\b/i],
  ['sped_up', /\bsped[- ]?up\b|\bspeed up\b|\bnightcore\b/i],
  ['slowed', /\bslowed\b|\bslow(?:ed)? ?(?:\+|and|&) ?reverb\b/i],
  [
    'cover',
    /\bcover\b|\btribute\b|\bmade famous by\b|\boriginally performed\b|\bin the style of\b/i,
  ],
  ['rerecorded', /\bre-?record(?:ed|ing)?\b|\b\w+['’]s version\b/i],
  ['remaster', /\bremaster(?:ed|izado)?\b/i],
  [
    'deluxe',
    /\bdeluxe\b|\bexpanded\b|\banniversary\b|\bbonus (?:track|edition)\b|\bspecial edition\b/i,
  ],
  ['mono', /\bmono\b|\bstereo\b/i],
];
const FEATURE = /^\s*(?:feat\.?|ft\.?|featuring|with)\s+(.+)$/i;
const INLINE_FEATURE = /\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i;
const BRACKET = /[([{]([^()[\]{}]*)[)\]}]/g;

const kindsIn = (text: string) =>
  PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);

export type ParsedTitle = {
  /** The song name without version notes and featured artists. */
  base: string;
  kinds: VersionKind[];
  featured: string[];
  /** Raw version notes, for example "Remastered 2009" or "Tiësto Remix". */
  notes: string[];
};

const cache = new Map<string, ParsedTitle>();

export function parseTitle(title: string): ParsedTitle {
  const known = cache.get(title);
  if (known) return known;
  const kinds = new Set<VersionKind>();
  const featured: string[] = [];
  const notes: string[] = [];
  const names = (text: string) => text.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean);
  const qualifier = (text: string) => {
    const feature = FEATURE.exec(text);
    if (feature) {
      featured.push(...names(feature[1]!));
      return true;
    }
    const found = kindsIn(text);
    if (!found.length) return false;
    found.forEach((kind) => kinds.add(kind));
    notes.push(text.trim());
    return true;
  };
  let base = title.replace(BRACKET, (whole, inner: string) => (qualifier(inner) ? ' ' : whole));
  // "Song - 2011 Remaster - Radio Edit": strip from the end while the tail is a qualifier.
  for (;;) {
    const at = Math.max(base.lastIndexOf(' - '), base.lastIndexOf(' – '), base.lastIndexOf(' — '));
    if (at <= 0 || !qualifier(base.slice(at + 3))) break;
    base = base.slice(0, at);
  }
  const inline = INLINE_FEATURE.exec(base);
  if (inline) {
    featured.push(...names(inline[1]!));
    base = base.slice(0, inline.index);
  }
  base = base.replace(/\s+/g, ' ').trim();
  const parsed = { base: base || title.trim(), kinds: [...kinds], featured, notes };
  if (cache.size > 20_000) cache.clear();
  cache.set(title, parsed);
  return parsed;
}

/** An album can make every track on it live or a compilation cut even when titles do not say so. */
export function albumKinds(album: string): VersionKind[] {
  const kinds = parseTitle(album).kinds.filter((kind) => kind !== 'cover');
  if (/\blive (?:at|in|from|on)\b|\bunplugged\b|\bin concert\b/i.test(album)) kinds.push('live');
  return [...new Set(kinds)];
}
