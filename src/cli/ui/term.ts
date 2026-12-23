/** Terminal capabilities and the global output options of one CLI invocation. */
export type OutputOptions = {
  json: boolean;
  quiet: boolean;
  verbose: boolean;
  debug: boolean;
  yes: boolean;
  noColor: boolean;
};

const defaults: OutputOptions = {
  json: false,
  quiet: false,
  verbose: false,
  debug: false,
  yes: false,
  noColor: false,
};
let options: OutputOptions = { ...defaults };

export const outputOptions = () => options;
export function setOutputOptions(next: Partial<OutputOptions>) {
  options = { ...defaults, ...next };
}

/** Both ends are a terminal that can report single key presses. */
export function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stdin.setRawMode);
}

/** Cursor movement: needed to redraw a menu in place. */
export function canRedraw() {
  if (!process.stdout.isTTY || process.env.TERM === 'dumb') return false;
  if (process.platform !== 'win32') return true;
  return Boolean(
    process.env.WT_SESSION ||
    process.env.ANSICON ||
    process.env.ConEmuANSI === 'ON' ||
    process.env.TERM_PROGRAM,
  );
}

export const colorEnabled = () =>
  !options.noColor && process.env.NO_COLOR === undefined && canRedraw();

export function color(code: string, value: string) {
  return colorEnabled() ? `\u001b[${code}m${value}\u001b[0m` : value;
}
export const bold = (value: string) => color('1', value);
export const dim = (value: string) => color('2', value);
export const green = (value: string) => color('32', value);
export const yellow = (value: string) => color('33', value);
export const red = (value: string) => color('31', value);
export const cyan = (value: string) => color('36', value);

export const plainText = (value: string) =>
  value.replace(/\u001b\]8;;.*?\u001b\\/g, '').replace(/\u001b\[[0-9;]*m/g, '');

export const columns = () => Math.max(20, Math.min(100, process.stdout.columns || 80));

export function wrap(value: string, width = columns() - 2) {
  const result: string[] = [];
  for (const paragraph of plainText(value).split('\n')) {
    const indent = /^\s*/.exec(paragraph)![0].slice(0, Math.floor(width / 2));
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      if (line && indent.length + line.length + 1 + word.length > width) {
        result.push(indent + line);
        line = word;
      } else line += `${line ? ' ' : ''}${word}`;
    }
    result.push(line ? indent + line : '');
  }
  return result;
}

/** Cancel is a normal outcome, never a silent one. The message stays for older callers. */
export class CancelledError extends Error {
  constructor() {
    super('Setup cancelled.');
  }
}
