/** `jamrelay` on a Docker host: handle service and release commands here, forward the rest. */
import { cliHelp, runLocal } from '../cli.js';
import type { Command } from '../cli/commands.js';
import { setDeploymentLanguage } from '../cli/i18n/index.js';
import { info } from '../cli/output.js';
import { CancelledError, isInteractive } from '../cli/ui/term.js';
import {
  containerState,
  deployment,
  inContainer,
  refreshHostCli,
  containerLanguage,
  type DockerDeployment,
} from './compose.js';
import * as service from './service.js';

/** Commands whose data must not be in use by a running server. */
async function whileStopped(target: DockerDeployment, args: string[]) {
  const running = (await containerState(target)).running;
  if (running && !args.includes('--yes')) {
    if (!isInteractive()) return inContainer(target, args); // refuses and explains
    const { promptConfirm } = await import('../cli/tui.js');
    info('The server has to be stopped for this and is started again afterwards.');
    if (!(await promptConfirm('Stop JamRelay now?', 'Yes', 'No', true))) throw new CancelledError();
  }
  if (running) await service.stop(target);
  try {
    return await inContainer(target, args);
  } finally {
    if (running) await service.start(target);
  }
}

export async function runOnHost(command: Command, args: string[], operands: string[]) {
  const name = command.name;
  // These need no deployment.
  if (name === 'help') {
    console.log(cliHelp(operands));
    return 0;
  }
  if (name === 'version') {
    const { APP_VERSION } = await import('../version.js');
    console.log(args.includes('--json') ? JSON.stringify({ version: APP_VERSION }) : APP_VERSION);
    return 0;
  }
  const target = await deployment();
  if (!target) {
    if (name === 'setup') return (await import('./install.js')).install(args);
    info('No JamRelay Docker deployment was found on this machine.');
    info('Install one with: jamrelay setup');
    return 1;
  }
  // Messages of the host command follow the language chosen for the deployment.
  if (!process.env.JAMRELAY_LANGUAGE) setDeploymentLanguage(await containerLanguage(target));
  if (name === 'start') return service.start(target);
  if (name === 'stop') return service.stop(target);
  if (name === 'restart') return service.restart(target);
  if (name === 'logs') return service.logs(target, args);
  if (name === 'health') return service.healthCheck(target);
  if (name === 'status') return service.status(target, args);
  if (name === 'doctor') return service.doctor(target, args);
  if (name === 'restore' && !args.includes('--dry-run')) return whileStopped(target, args);
  if (name === 'update' || name === 'rollback' || name.startsWith('update ')) {
    const words = name === 'update check' ? ['update', '--check', ...args.slice(2)] : args;
    const code = await runLocal(
      command.name === 'update check' ? { ...command, name: 'update' } : command,
      words,
      operands,
    );
    // The host command always matches what is now running.
    if (code === 0 && (name === 'update' || name === 'rollback'))
      if (await refreshHostCli(target).catch(() => false))
        info('✓ The jamrelay command was updated to the same version.');
    return code;
  }
  return inContainer(target, args);
}
