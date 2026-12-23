/** stop, restart and logs for an installation that runs directly with Node.js. */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fail, info, ok } from '../cli/output.js';
import { installationPaths } from '../runtime/installation.js';
import { backgroundPid, readBackgroundLogTail, startInBackground } from '../runtime/background.js';
import { printLines } from './logs.js';

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export async function localService(name: 'stop' | 'restart' | 'logs', args: string[]) {
  const data = installationPaths().data;
  if (process.env.JAMRELAY_INSTALL_MODE === 'docker') {
    fail(`Run jamrelay ${name} on the Docker host, not inside the container.`);
    return 1;
  }
  if (name === 'logs') {
    const log = join(data, 'jamrelay-server.log');
    if (!existsSync(log)) {
      info('There is no log file. A server started with `jamrelay start` logs to its terminal.');
      return 1;
    }
    const value = (flag: string) => args[args.indexOf(flag) + 1];
    const count = args.includes('--tail') ? Number(value('--tail')) || 1e9 : 100;
    const lines = printLines({
      errors: args.includes('--errors'),
      grep: args.includes('--grep') ? value('--grep') : undefined,
      raw: args.includes('--json'),
    });
    lines.write(`${readBackgroundLogTail(log, count)}\n`);
    lines.end();
    return 0;
  }
  const pid = backgroundPid();
  if (!pid || !alive(pid)) {
    if (name === 'restart') return start();
    info('No server started by `jamrelay setup` or `restart` is running.');
    info(
      'A server you started yourself is stopped where you started it (Ctrl+C or your service manager).',
    );
    return 0;
  }
  process.kill(pid, 'SIGTERM');
  for (let attempt = 0; attempt < 60 && alive(pid); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 500));
  if (alive(pid)) {
    fail(`The server (process ${pid}) did not stop within 30 seconds.`);
    return 1;
  }
  rmSync(join(data, 'jamrelay.pid'), { force: true });
  ok('JamRelay is stopped.');
  return name === 'restart' ? start() : 0;

  async function start() {
    const started = await startInBackground();
    if (!started.healthy) {
      fail(`JamRelay did not become healthy. Log: ${started.log}`);
      return 1;
    }
    ok(`JamRelay is running in the background (process ${started.pid}). Log: ${started.log}`);
    return 0;
  }
}
