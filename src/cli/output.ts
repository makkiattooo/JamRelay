/** How results look. Commands hand over data; this turns it into text or JSON. */
import { formatField } from './format.js';
import { currentLanguage, knownMessage } from './i18n/index.js';
import { bold, columns, dim, green, red, yellow, plainText, outputOptions } from './ui/term.js';

export const header = (title: string) => console.log(`${bold(title)}\n`);
export const ok = (message: string) => console.log(`${green('✓')} ${knownMessage(message)}`);
export const warn = (message: string) => console.log(`${yellow('!')} ${knownMessage(message)}`);
export const info = (message: string) => console.log(knownMessage(message));
export const fail = (message: string) => console.error(`${red('✗')} ${knownMessage(message)}`);
/** Progress goes to stderr so that stdout stays a clean result. */
export const step = (message: string) => {
  if (!outputOptions().quiet && !outputOptions().json)
    console.error(`${dim('›')} ${knownMessage(message)}`);
};

/** Fields that carry sentences written by JamRelay, not data. */
const prose = (key: string, value: string) =>
  /^(result|warning|effect|fix|missing_permissions|runtime|message|problems|detail)$/.test(key)
    ? knownMessage(value)
    : value;
const scalar = (value: unknown, key = '') =>
  value === null || value === undefined || value === ''
    ? '—'
    : Array.isArray(value)
      ? value.map((item) => prose(key, String(item))).join(', ') || '—'
      : typeof value === 'boolean'
        ? knownMessage(value ? 'yes' : 'no')
        : prose(key, String(formatField(key, value)));
const flat = (value: unknown) =>
  value === null ||
  typeof value !== 'object' ||
  (Array.isArray(value) && value.every((item) => item === null || typeof item !== 'object'));
// Setting names stay as they are: they are typed back into `config set`.
const title = (key: string) =>
  /^[A-Z][A-Z0-9_]*$/.test(key)
    ? key
    : knownMessage(
        key
          .replace(/([a-z])([A-Z])/g, '$1 $2')
          .replace(/_/g, ' ')
          .toLowerCase()
          .replace(/^./, (c) => c.toUpperCase()),
        currentLanguage(),
      );

export function table(rows: Record<string, unknown>[]) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) =>
    rows.every((row) => flat(row[key])),
  );
  const cells = rows.map((row) => keys.map((key) => plainText(scalar(row[key], key))));
  const widths = keys.map((key, i) =>
    Math.max(title(key).length, ...cells.map((row) => row[i]!.length)),
  );
  const total = widths.reduce((sum, width) => sum + width + 2, 0);
  // A table that would wrap is harder to read than one block per record.
  if (!process.stdout.isTTY || total <= columns())
    return [
      dim(keys.map((key, i) => title(key).padEnd(widths[i]!)).join('  ')),
      ...cells.map((row) =>
        row
          .map((cell, i) => cell.padEnd(widths[i]!))
          .join('  ')
          .trimEnd(),
      ),
    ].join('\n');
  return rows.map((row) => describe(row)).join('\n\n');
}

/** Readable form of any result object. */
export function describe(value: unknown, indent = '', field = ''): string {
  if (flat(value)) return `${indent}${scalar(value, field)}`;
  if (Array.isArray(value))
    return value.every(
      (item) => item && typeof item === 'object' && Object.values(item).every(flat),
    )
      ? table(value as Record<string, unknown>[])
          .split('\n')
          .map((line) => indent + line)
          .join('\n')
      : value.map((item) => describe(item, indent)).join('\n\n');
  const entries = Object.entries(value as Record<string, unknown>);
  const width = Math.max(0, ...entries.filter(([, v]) => flat(v)).map(([k]) => title(k).length));
  return entries
    .map(([key, v]) =>
      flat(v)
        ? `${indent}${`${title(key)}:`.padEnd(width + 2)}${scalar(v, key)}`
        : `${indent}${title(key)}:\n${
            Array.isArray(v) && !v.length ? `${indent}  —` : describe(v, `${indent}  `)
          }`,
    )
    .join('\n');
}

export function emit(data: unknown, human?: () => string) {
  if (outputOptions().json) console.log(JSON.stringify(data));
  else console.log(human ? knownMessage(human()) : describe(data));
}
