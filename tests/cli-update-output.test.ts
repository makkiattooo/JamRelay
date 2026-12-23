import { afterEach, describe, expect, it, vi } from 'vitest';

const runUpdateCommand = vi.fn(async (command: string) => {
  console.log(`${command} result`);
  return 0;
});
vi.mock('../src/update/cli.js', () => ({ runUpdateCommand }));

const { runCli } = await import('../src/cli.js');
const tty = [process.stdin.isTTY, process.stdout.isTTY];

afterEach(() => {
  process.stdin.isTTY = tty[0]!;
  process.stdout.isTTY = tty[1]!;
  vi.restoreAllMocks();
});

describe('update output in a terminal', () => {
  it.each([['update'], ['update', '--check'], ['rollback']])(
    'writes "%s %s" directly instead of to a screen that disappears',
    async (...args) => {
      process.stdin.isTTY = true;
      process.stdout.isTTY = true;
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const screen = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
      expect(await runCli(args.filter(Boolean))).toBe(0);
      expect(log).toHaveBeenCalledWith(`${args[0]} result`);
      expect(screen.mock.calls.join('')).not.toContain('[?1049h');
    },
  );
});
