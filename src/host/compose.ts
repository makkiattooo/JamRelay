/** The registered Docker deployment, as seen from the machine that runs it. */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { packageRoot } from '../runtime/installation.js';
import { detectDocker } from '../update/docker-target.js';
import { UpdateError } from '../update/errors.js';
import { run, type Run } from '../update/exec.js';
import { UpdateStore, updateDirectory, type Deployment } from '../update/store.js';

export type DockerDeployment = Extract<Deployment, { type: 'docker' }>;

/** Set by the installed host launcher, or implied by an earlier `update register`. */
export function isHost(env = process.env) {
  if (env.JAMRELAY_INSTALL_MODE === 'docker') return false;
  if (env.JAMRELAY_HOST === '1') return true;
  if (env.JAMRELAY_HOST === '0' || !existsSync(join(updateDirectory(), 'deployment.json')))
    return false;
  try {
    return new UpdateStore().deployment()?.type === 'docker';
  } catch {
    return false;
  }
}

/** The registered deployment, or the only JamRelay Compose service on this machine. */
export async function deployment(runner: Run = run): Promise<DockerDeployment | undefined> {
  const store = new UpdateStore();
  const saved = store.deployment();
  if (saved) return saved.type === 'docker' ? saved : undefined;
  const found = await detectDocker(runner);
  if (found.length > 1)
    throw new UpdateError(
      'AMBIGUOUS',
      `Several JamRelay containers found (${found.map((d) => d.project).join(', ')}). Keep one, then run jamrelay update register.`,
    );
  if (found[0]) store.saveDeployment(found[0]);
  return found[0];
}

export const composeArgs = (target: DockerDeployment, ...args: string[]) => [
  'compose',
  '--project-directory',
  target.projectDirectory,
  '-p',
  target.project,
  ...target.composeFiles.flatMap((file) => ['-f', file]),
  ...args,
];

export const compose = (target: DockerDeployment, ...args: string[]) =>
  run('docker', composeArgs(target, ...args), { cwd: target.projectDirectory });

/**
 * Hands the terminal to another program: input, output, errors, exit code and Ctrl+C all
 * pass straight through.
 */
export function attach(command: string, args: string[], cwd?: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit', cwd });
    // The terminal delivers Ctrl+C to both processes; the child decides what it means.
    const ignore = () => {};
    const forward = () => child.kill('SIGTERM');
    process.on('SIGINT', ignore);
    process.on('SIGTERM', forward);
    const done = (code: number) => {
      process.off('SIGINT', ignore);
      process.off('SIGTERM', forward);
      resolve(code);
    };
    child.on('error', () => {
      console.error(`✗ ${command} is not installed or not on PATH.`);
      done(127);
    });
    child.on('close', (code, signal) => done(code ?? (signal === 'SIGINT' ? 130 : 143)));
  });
}

export type ContainerState = {
  id?: string;
  running: boolean;
  status: string;
  startedAt?: string;
  image?: string;
};

export async function containerState(target: DockerDeployment): Promise<ContainerState> {
  const id = (await compose(target, 'ps', '-a', '-q', target.service)).trim().split('\n')[0];
  if (!id) return { running: false, status: 'not created' };
  const [info] = JSON.parse(await run('docker', ['inspect', id])) as any[];
  return {
    id,
    running: Boolean(info.State?.Running),
    status: info.State?.Health?.Status ?? info.State?.Status ?? 'unknown',
    startedAt: info.State?.StartedAt,
    image: info.Config?.Image,
  };
}

const HEALTH = `fetch('http://127.0.0.1:'+(process.env.PORT||5267)+'/health').then(r=>r.json()).then(h=>process.stdout.write(JSON.stringify(h)))`;

export async function health(target: DockerDeployment) {
  try {
    return JSON.parse(
      await compose(target, 'exec', '-T', target.service, 'node', '-e', HEALTH),
    ) as { status?: string; version?: string; uptime_seconds?: number };
  } catch {
    return undefined;
  }
}

const LANGUAGE = `let v=process.env.JAMRELAY_LANGUAGE;if(!v)try{v=require('util').parseEnv(require('fs').readFileSync(process.env.JAMRELAY_CONFIG_PATH||'/data/jamrelay.env','utf8')).JAMRELAY_LANGUAGE}catch{}process.stdout.write(v||'')`;

/** Only the language is read; nothing else of the settings leaves the container. */
export async function containerLanguage(target: DockerDeployment) {
  try {
    const found = await compose(target, 'exec', '-T', target.service, 'node', '-e', LANGUAGE);
    return found.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Container running is not the same as application ready; only /health says the latter. */
export async function waitForHealth(target: DockerDeployment, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const answer = await health(target);
    if (answer?.status === 'ok') return answer;
    const state = await containerState(target);
    if (!state.running && state.status !== 'created') return undefined;
    if (Date.now() > deadline) return undefined;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

/** Runs a JamRelay command inside the deployment, in the running container if there is one. */
export async function inContainer(target: DockerDeployment, args: string[]): Promise<number> {
  const terminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const environment = ['NO_COLOR', 'JAMRELAY_LANGUAGE', 'TERM'].flatMap((name) =>
    process.env[name] ? ['-e', `${name}=${process.env[name]}`] : [],
  );
  const state = await containerState(target);
  if (state.running)
    return attach('docker', [
      'exec',
      ...(terminal ? ['-it'] : []),
      ...environment,
      state.id!,
      'node',
      'dist/cli.js',
      ...args,
    ]);
  // Nothing to attach to: a one-off container with the same volume and settings.
  return attach(
    'docker',
    composeArgs(
      target,
      'run',
      '--rm',
      '--no-deps',
      ...(terminal ? [] : ['-T']),
      ...environment,
      target.service,
      ...args,
    ),
    target.projectDirectory,
  );
}

/**
 * Keeps the host command at the version that is running by copying the program out of the
 * container. Only the installed launcher owns its files, so nothing else is ever replaced.
 */
export async function refreshHostCli(target: DockerDeployment, root = resolve(packageRoot)) {
  if (process.env.JAMRELAY_HOST !== '1' && !/jamrelay[\\/]cli[\\/]?$/.test(root)) return false;
  const state = await containerState(target);
  if (!state.id) return false;
  const version = (directory: string) =>
    JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).version as string;
  const next = `${root}.new`;
  const previous = `${root}.old`;
  rmSync(next, { recursive: true, force: true });
  await run('docker', ['cp', `${state.id}:/app/.`, next]);
  if (!existsSync(join(next, 'dist', 'cli.js')) || version(next) === version(root)) {
    rmSync(next, { recursive: true, force: true });
    return false;
  }
  rmSync(previous, { recursive: true, force: true });
  renameSync(root, previous);
  renameSync(next, root);
  rmSync(previous, { recursive: true, force: true });
  return true;
}
