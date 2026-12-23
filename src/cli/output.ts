/** How results look. Commands hand over data; this turns it into text or JSON. */
import { bold, columns, dim, green, red, yellow, plainText, outputOptions } from './ui/term.js';

export const header = (title: string) => console.log(`${bold(title)}\n`);
export const ok = (message: string) => console.log(`${green('✓')} ${message}`);
export const warn = (message: string) => console.log(`${yellow('!')} ${message}`);
export const info = (message: string) => console.log(message);
export const fail = (message: string) => console.error(`${red('✗')} ${message}`);
/** Progress goes to stderr so that stdout stays a clean result. */
export const step = (message: string) => {
  if (!outputOptions().quiet && !outputOptions().json) console.error(`${dim('›')} ${message}`);
};

const scalar = (value: unknown) =>
  value === null || value === undefined || value === ''
    ? '—'
    : Array.isArray(value)
      ? value.map(String).join(', ') || '—'
      : typeof value === 'boolean'
        ? value
          ? 'yes'
          : 'no'
        : String(value);
const flat = (value: unknown) =>
  value === null ||
  typeof value !== 'object' ||
  (Array.isArray(value) && value.every((item) => item === null || typeof item !== 'object'));
// Setting names stay as they are: they are typed back into `config set`.
const title = (key: string) =>
  /^[A-Z][A-Z0-9_]*$/.test(key)
    ? key
    : key
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/_/g, ' ')
        .replace(/^./, (c) => c.toUpperCase());

export function table(rows: Record<string, unknown>[]) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) =>
    rows.every((row) => flat(row[key])),
  );
  const cells = rows.map((row) => keys.map((key) => plainText(scalar(row[key]))));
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
export function describe(value: unknown, indent = ''): string {
  if (flat(value)) return `${indent}${scalar(value)}`;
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
        ? `${indent}${`${title(key)}:`.padEnd(width + 2)}${scalar(v)}`
        : `${indent}${title(key)}:\n${
            Array.isArray(v) && !v.length ? `${indent}  —` : describe(v, `${indent}  `)
          }`,
    )
    .join('\n');
}

export function emit(data: unknown, human?: () => string) {
  if (outputOptions().json) console.log(JSON.stringify(data));
  else console.log(human ? human() : describe(data));
}
