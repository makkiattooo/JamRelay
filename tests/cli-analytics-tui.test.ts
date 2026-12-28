import { afterEach, expect, it, vi } from 'vitest';
import { onboard } from '../src/cli/guided.js';
import { listeningReport } from '../src/analytics/report.js';
import { harness } from './fixtures/harness.js';

const { choose, panel, run } = vi.hoisted(() => ({
  choose: vi.fn(),
  panel: vi.fn(),
  run: vi.fn(),
}));
vi.mock('../src/cli/tui.js', async (original) => ({
  ...(await original<typeof import('../src/cli/tui.js')>()),
  selectOption: choose,
  showPanel: panel,
  promptText: async (_label: string, fallback: string) => fallback,
  waitForEnter: async () => {},
}));
vi.mock('../src/operator.js', () => ({ runOperator: run }));

const tty = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  if (tty) Object.defineProperty(process.stdin, 'isTTY', tty);
  else delete process.stdin.isTTY;
});

it.each([0, 1])('renders only the report or error, not successful JSON (exit %i)', async (code) => {
  const { directory } = await harness();
  vi.stubEnv('JAMRELAY_DATA_DIR', directory);
  vi.stubEnv('JAMRELAY_CONFIG_PATH', directory + '/settings.env');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', 'test');
  vi.stubEnv('JAMRELAY_LANGUAGE', 'en');
  Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
  for (const value of ['analytics', 'report', 'artist', 'combined', 'plays', 'exit'])
    choose.mockResolvedValueOnce(value);
  const report = listeningReport({ connectionId: 'spotify-default', group: 'artist' });
  const json = JSON.stringify(code === 0 ? report : { error: 'test failure' });
  run.mockImplementationOnce(async (_args: string[], output: (s: string) => void) => {
    output(json);
    return code;
  });
  await onboard();
  expect(panel).toHaveBeenCalledTimes(1);
  if (code === 0) {
    expect(panel.mock.calls[0]![1]).toContain('Records: 0');
    expect(panel.mock.calls[0]![1]).not.toContain(json);
  } else expect(panel.mock.calls[0]![1]).toBe(json);
});
