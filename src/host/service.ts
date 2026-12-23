/** start, stop, restart, logs, status, health and doctor for a Docker deployment. */
import { spawn } from 'node:child_process';
import { emit, fail, info, ok, step, warn } from '../cli/output.js';
import { outputOptions } from '../cli/ui/term.js';
import { APP_VERSION } from '../version.js';
import {
  compose,
  composeArgs,
  containerState,
  health,
  inContainer,
  refreshHostCli,
  waitForHealth,
  type DockerDeployment,
} from './compose.js';
import { printLines } from './logs.js';

const uptime = (from?: string) => {
  if (!from) return undefined;
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(from)) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};

async function ready(target: DockerDeployment, verb: string) {
  step('Waiting for the server to become healthy');
  const answer = await waitForHealth(target);
  if (!answer) {
    fail(`JamRelay was ${verb} but is not healthy.`);
    info('See what happened: jamrelay logs --tail 50');
    return 1;
  }
  emit(
    { running: true, healthy: true, version: answer.version },
    () => `✓ JamRelay ${answer.version} is ${verb} and healthy.`,
  );
  return 0;
}

export async function start(target: DockerDeployment) {
  const state = await containerState(target);
  if (state.running && (await health(target))?.status === 'ok') {
    emit({ running: true, changed: false }, () => '✓ JamRelay is already running and healthy.');
    return 0;
  }
  step('Starting the service');
  await compose(target, 'up', '-d', '--no-deps', '--no-build', target.service);
  return ready(target, 'started');
}

export async function stop(target: DockerDeployment) {
  if (!(await containerState(target)).running) {
    emit({ running: false, changed: false }, () => '✓ JamRelay is already stopped.');
    return 0;
  }
  step('Stopping the service (running operations are finished first)');
  await compose(target, 'stop', '-t', '30', target.service);
  emit({ running: false, changed: true }, () => '✓ JamRelay is stopped. Start it: jamrelay start');
  return 0;
}

export async function restart(target: DockerDeployment) {
  if (!(await containerState(target)).running) return start(target);
  step('Restarting the service (running operations are finished first)');
  await compose(target, 'restart', '-t', '30', target.service);
  return ready(target, 'restarted');
}

export async function logs(target: DockerDeployment, args: string[]) {
  const value = (flag: string) => {
    const index = args.indexOf(flag);
    return index < 0 ? undefined : args[index + 1];
  };
  const tail = value('--tail') ?? (value('--since') ? undefined : '100');
  if (tail !== undefined && !/^(\d+|all)$/.test(tail)) {
    fail('--tail needs a number of lines or "all".');
    return 2;
  }
  const follow = args.includes('--follow');
  const lines = printLines({
    errors: args.includes('--errors'),
    grep: value('--grep'),
    raw: outputOptions().json,
  });
  const child = spawn(
    'docker',
    composeArgs(
      target,
      'logs',
      '--no-color',
      '--no-log-prefix',
      ...(tail ? ['--tail', tail] : []),
      ...(value('--since') ? ['--since', value('--since')!] : []),
      ...(follow ? ['--follow'] : []),
      target.service,
    ),
    { cwd: target.projectDirectory, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let problem = '';
  child.stdout.on('data', (chunk) => lines.write(chunk));
  child.stderr.on('data', (chunk) => {
    problem += String(chunk);
    lines.write(chunk);
  });
  const ignore = () => {};
  process.on('SIGINT', ignore);
  const code = await new Promise<number>((resolve) => {
    child.on('error', () => resolve(127));
    child.on('close', (result, signal) => resolve(result ?? (signal ? 130 : 1)));
  });
  process.off('SIGINT', ignore);
  const printed = lines.end();
  if (code !== 0 && code !== 130) {
    fail(`Docker could not read the logs (exit ${code}). ${problem.trim().slice(0, 200)}`);
    return 1;
  }
  if (!printed && !follow && !outputOptions().json) info('No log lines match.');
  return 0;
}

export async function healthCheck(target: DockerDeployment) {
  const state = await containerState(target);
  const answer = state.running ? await health(target) : undefined;
  const healthy = answer?.status === 'ok';
  emit({ healthy, container: state.status, version: answer?.version ?? null }, () =>
    healthy
      ? `✓ Healthy (JamRelay ${answer!.version}).`
      : `✗ Not healthy: container ${state.status}.`,
  );
  return healthy ? 0 : 1;
}

/** Container facts from the host, followed by the application's own report. */
export async function status(target: DockerDeployment, args: string[]) {
  const state = await containerState(target);
  if (!outputOptions().json) {
    info('Service');
    info(`  Container:      ${state.running ? 'running' : 'stopped'} (${state.status})`);
    if (state.running) info(`  Uptime:         ${uptime(state.startedAt) ?? '—'}`);
    info(`  Deployment:     ${target.project}/${target.service} in ${target.projectDirectory}`);
    info(`  Host command:   ${APP_VERSION}`);
    info('');
  }
  const code = await inContainer(target, ['status', ...args.filter((a) => a !== 'status')]);
  if (!state.running && !outputOptions().json)
    warn('The server is stopped. Start it: jamrelay start');
  return state.running ? code : 1;
}

export async function doctor(target: DockerDeployment, args: string[]) {
  const json = outputOptions().json;
  const state = await containerState(target);
  if (!state.running && args.includes('--fix')) {
    step('Starting the stopped service');
    await compose(target, 'up', '-d', '--no-deps', '--no-build', target.service);
    await waitForHealth(target);
  }
  const current = await containerState(target);
  const answer = current.running ? await health(target) : undefined;
  if (!json) {
    info('Host checks');
    ok(`Docker and Compose answer; deployment ${target.project} found.`);
    if (!current.running) fail('The server container is stopped. Fix: jamrelay start');
    else if (answer?.status !== 'ok')
      fail('The server is not healthy. See: jamrelay logs --errors');
    else ok('The server is running and healthy.');
    if (answer?.version && answer.version !== APP_VERSION)
      warn(
        `The host command is ${APP_VERSION} but the server runs ${answer.version}. Fix: jamrelay doctor --fix`,
      );
    info('');
  }
  if (args.includes('--fix') && (await refreshHostCli(target)) && !json)
    ok('The host command was updated to the running version.');
  const code = await inContainer(target, args);
  return answer?.status === 'ok' ? code : 1;
}
