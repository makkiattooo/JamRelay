/**
 * Titles, descriptions and names come from other people on the music service and
 * end up in an agent's context. Strip what can hide or disguise instructions and
 * bound their length. The text stays data: it is never interpreted by JamRelay.
 */
const HIDDEN =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu;
const LIMIT = 2000;
const FREE_TEXT = new Set([
  'name',
  'title',
  'description',
  'displayName',
  'owner',
  'reason',
  'artist',
  'album',
  'label',
  'note',
]);

export function sanitizeProviderText<T>(value: T, key = ''): T {
  if (typeof value === 'string') {
    if (!FREE_TEXT.has(key)) return value;
    const clean = value.replace(HIDDEN, '');
    return (clean.length > LIMIT ? clean.slice(0, LIMIT) + '…' : clean) as T;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeProviderText(item, key)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, sanitizeProviderText(v, k)]),
    ) as T;
  return value;
}
