import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { localBaseUrl } from '../config.js';
import { installationPaths, readSettings } from './installation.js';

export type BackgroundStart = {
  pid: number | undefined;
  healthy: boolean;
  log: string;
};

/**
 * Starts `jamrelay start --yes` as a detached process. Its output goes to a log file
 * because there is no terminal left to attach to; health is polled before reporting success.
 */
export async function startInBackground(timeoutMs = 30_000): Promise<BackgroundStart> {
  const paths = installationPaths();
  mkdirSync(paths.data, { recursive: true, mode: 0o700 });
  const log = join(paths.data, 'jamrelay-server.log');
  const output = openSync(log, 'a', 0o600);
  let exited = false;
  try {
    const child = spawn(process.execPath, [process.argv[1], 'start', '--yes'], {
      detached: true,
      stdio: ['ignore', output, output],
      windowsHide: true,
      env: process.env,
    });
    child.on('exit', () => {
      exited = true;
    });
    child.on('error', () => {
      exited = true;
    });
    child.unref();
    if (child.pid)
      writeFileSync(join(paths.data, 'jamrelay.pid'), String(child.pid), { mode: 0o600 });
    const health = new URL(
      '/health',
      localBaseUrl({ ...readSettings(paths.config), ...process.env }),
    );
    const deadline = Date.now() + timeoutMs;
    while (!exited && Date.now() < deadline) {
      try {
        const response = await fetch(health, { signal: AbortSignal.timeout(2000) });
        if (response.status === 200) return { pid: child.pid, healthy: true, log };
      } catch {
        // Not listening yet; keep polling until the deadline or until the child exits.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return { pid: child.pid, healthy: false, log };
  } finally {
    closeSync(output);
  }
}

export function readBackgroundLogTail(log: string, lines = 12) {
  try {
    return readFileSync(log, 'utf8').trimEnd().split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
}

export const processAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Asks a background server to finish; false when it is still there after 30 seconds. */
export async function stopProcess(pid: number, data = installationPaths().data) {
  process.kill(pid, 'SIGTERM');
  for (let attempt = 0; attempt < 60 && processAlive(pid); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 500));
  if (processAlive(pid)) return false;
  rmSync(join(data, 'jamrelay.pid'), { force: true });
  return true;
}

/** The process `startInBackground` last started, if it recorded one. */
export function backgroundPid(data = installationPaths().data) {
  try {
    const pid = Number(readFileSync(join(data, 'jamrelay.pid'), 'utf8'));
    return Number.isSafeInteger(pid) && pid > 1 ? pid : undefined;
  } catch {
    return undefined;
  }
}
