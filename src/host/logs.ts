/** Server log lines are JSON; on a terminal they read better as time, level and message. */
import { dim, red, yellow } from '../cli/ui/term.js';

export type LogFilter = { errors?: boolean; grep?: string; raw?: boolean };

const names: Record<number, string> = {
  10: 'trace',
  20: 'debug',
  30: 'info',
  40: 'warn',
  50: 'error',
  60: 'fatal',
};

export function formatLogLine(line: string, filter: LogFilter): string | undefined {
  let record: any;
  try {
    record = JSON.parse(line);
  } catch {
    record = undefined;
  }
  if (filter.errors && !(Number(record?.level) >= 40 || /\b(error|fatal|warn)/i.test(line)))
    return undefined;
  if (filter.grep && !line.toLowerCase().includes(filter.grep.toLowerCase())) return undefined;
  if (filter.raw || !record || typeof record !== 'object' || !record.level) return line;
  const { level, time, msg, pid, hostname, ...rest } = record;
  void pid;
  void hostname;
  const label = (names[level as number] ?? String(level)).padEnd(5);
  const colored = level >= 50 ? red(label) : level >= 40 ? yellow(label) : label;
  const at = time ? new Date(time).toISOString().replace('T', ' ').slice(0, 19) : '';
  const extra = Object.keys(rest).length ? ` ${dim(JSON.stringify(rest))}` : '';
  return `${dim(at)} ${colored} ${msg ?? ''}${extra}`;
}

/** Splits a stream into lines and prints the ones that pass the filter. */
export function printLines(filter: LogFilter) {
  let rest = '';
  let printed = 0;
  const print = (line: string) => {
    const text = formatLogLine(line, filter);
    if (text === undefined) return;
    printed++;
    process.stdout.write(`${text}\n`);
  };
  return {
    write(chunk: unknown) {
      const lines = (rest + String(chunk)).split('\n');
      rest = lines.pop()!;
      lines.forEach(print);
    },
    end() {
      if (rest) print(rest);
      rest = '';
      return printed;
    },
  };
}
