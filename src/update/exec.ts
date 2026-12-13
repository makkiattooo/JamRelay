import { spawn } from 'node:child_process';
import { UpdateError } from './errors.js';

export type Run = (
  command: string,
  args: string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number },
) => Promise<string>;

/** No shell: arguments are never interpreted. Output is returned, errors are summarized. */
export const run: Run = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    // npm is a .cmd script on Windows; run its JavaScript entry point with this Node.
    const [file, argv] =
      command === 'npm' && process.platform === 'win32' && process.env.npm_execpath
        ? [process.execPath, [process.env.npm_execpath, ...args]]
        : command === 'npm' && process.platform === 'win32'
          ? ['cmd.exe', ['/d', '/s', '/c', 'npm', ...args]]
          : [command, args];
    const child = spawn(file, argv, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 10 * 60_000);
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', () => {
      clearTimeout(timer);
      reject(new UpdateError('COMMAND_MISSING', `${command} is not installed or not on PATH.`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve(stdout);
      reject(
        new UpdateError(
          'COMMAND_FAILED',
          `${command} ${args.slice(0, 3).join(' ')} failed (exit ${code}): ${stderr.trim().split('\n').slice(-3).join(' | ').slice(0, 400)}`,
        ),
      );
    });
  });
