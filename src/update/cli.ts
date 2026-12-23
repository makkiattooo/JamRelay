import { resolve } from 'node:path';
import semver from 'semver';
import { formatTime } from '../cli/format.js';
import { currentLanguage, knownMessage, yesNo } from '../cli/i18n/index.js';
import { changeState, readState } from '../cli/state.js';
import { installation } from '../cli/releases.js';
import { installationPaths, packageRoot } from '../runtime/installation.js';
import { DockerTarget, detectDocker } from './docker-target.js';
import { check, rollback, update, type Plan } from './engine.js';
import { UpdateError } from './errors.js';
import { run } from './exec.js';
import { TRUSTED_RELEASE_KEYS } from './keys.js';
import { LocalTarget } from './local-target.js';
import type { Channel } from './releases.js';
import { UpdateStore, type Deployment } from './store.js';
import type { UpdateTarget } from './target.js';

export const UPDATE_USAGE =
  'Usage: jamrelay update [--check|--dry-run] [--yes] [--channel stable|beta|nightly] [--version X] [--json] | update history | update register [--docker|--npm|--source] [--stop CMD] [--start CMD] [--health URL] | rollback [--yes] [--restore-data]';

type Options = {
  check: boolean;
  dryRun: boolean;
  yes: boolean;
  json: boolean;
  restoreData: boolean;
  channel?: Channel;
  version?: string;
  kind?: 'docker' | 'npm' | 'source';
  stop?: string;
  start?: string;
  health?: string;
};

export function parseOptions(args: string[]): Options {
  const options: Options = {
    check: false,
    dryRun: false,
    yes: false,
    json: false,
    restoreData: false,
  };
  const usage = () => new UpdateError('USAGE', UPDATE_USAGE);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const value = () => {
      const next = args[++i];
      if (!next || next.startsWith('--')) throw usage();
      return next;
    };
    if (arg === '--check') options.check = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--yes') options.yes = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--quiet') continue;
    else if (arg === '--restore-data') options.restoreData = true;
    else if (arg === '--channel') {
      const channel = value();
      if (channel !== 'stable' && channel !== 'beta' && channel !== 'nightly') throw usage();
      options.channel = channel;
    } else if (arg === '--version') {
      const version = semver.valid(value());
      if (!version) throw usage();
      options.version = version;
    } else if (arg === '--docker') options.kind = 'docker';
    else if (arg === '--npm') options.kind = 'npm';
    else if (arg === '--source') options.kind = 'source';
    else if (arg === '--stop') options.stop = value();
    else if (arg === '--start') options.start = value();
    else if (arg === '--health') options.health = value();
    else throw usage();
  }
  return options;
}

async function detect(options: Options): Promise<Deployment> {
  if (process.env.JAMRELAY_INSTALL_MODE === 'docker' || installation() === 'docker')
    throw new UpdateError(
      'RUN_ON_HOST',
      'Updates run on the Docker host, not inside the container. Install the host CLI (docs/operations/updating.md) and run jamrelay update there.',
    );
  if (!options.kind || options.kind === 'docker') {
    const found = await detectDocker(run).catch(() => []);
    if (found.length > 1)
      throw new UpdateError(
        'AMBIGUOUS',
        `Several JamRelay containers found (${found.map((d) => d.project).join(', ')}). Stop the ones you do not want to manage, then run jamrelay update register.`,
      );
    if (found.length) return found[0]!;
    if (options.kind === 'docker')
      throw new UpdateError('NO_CONTAINER', 'No JamRelay Docker Compose service was found.');
  }
  const kind = options.kind ?? installation();
  if (kind !== 'npm' && kind !== 'source')
    throw new UpdateError('UNKNOWN_INSTALL', 'The installation type could not be detected.');
  const paths = installationPaths();
  const split = (command?: string) => command?.split(' ').filter(Boolean);
  return {
    type: kind,
    packageRoot: resolve(packageRoot),
    configPath: paths.config,
    dataDirectory: paths.data,
    stopCommand: split(options.stop),
    startCommand: split(options.start),
    healthUrl: options.health,
  };
}

const targetFor = (deployment: Deployment): UpdateTarget =>
  deployment.type === 'docker'
    ? new DockerTarget(deployment, run)
    : new LocalTarget(deployment, run);

async function confirmOnTerminal(question: string, yes: boolean) {
  if (yes) return true;
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new UpdateError('CONFIRMATION_REQUIRED', 'Run again with --yes to confirm.');
  const { createInterface } = await import('node:readline/promises');
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await terminal.question(`${knownMessage(question)} [y/N] `);
    return yesNo(answer, currentLanguage()) === true;
  } finally {
    terminal.close();
  }
}

const describe = (plan: Plan) =>
  [
    'JamRelay Update',
    `Installed version: ${plan.from}`,
    `Release channel:   ${plan.channel}`,
    '',
    ...(plan.available
      ? [
          `Update available: ${plan.from} -> ${plan.to}`,
          plan.migrates ? 'The database will be migrated.' : 'No database migration.',
          'A backup is taken first; if the new version is not healthy, the old one comes back.',
          'The server is unavailable for a short time while it restarts.',
          '',
          plan.notes || 'No release notes.',
        ]
      : ['✓ You are running the latest version of this channel.']),
  ].join('\n');

export async function runUpdateCommand(command: string, args: string[]): Promise<number> {
  const json = args.includes('--json');
  const print = (human: string, data: unknown) =>
    console.log(json ? JSON.stringify(data) : knownMessage(human));
  const log = (message: string) => {
    if (!args.includes('--quiet')) console.error(`› ${knownMessage(message)}`);
  };
  try {
    // Checked before anything touches the file system: the container is read-only.
    if (process.env.JAMRELAY_INSTALL_MODE === 'docker')
      throw new UpdateError(
        'RUN_ON_HOST',
        'Updates run on the Docker host, not inside the container. Install the host CLI (docs/operations/updating.md) and run jamrelay update there.',
      );
    const store = new UpdateStore();
    const [first, ...rest] = args;
    if (command === 'update' && first === 'history') {
      const history = store.history();
      print(
        history.length
          ? history
              .map(
                (e) =>
                  `${formatTime(e.at)}  ${e.action.padEnd(8)} ${e.from} -> ${e.to}  ${e.outcome}${e.detail ? `  (${e.detail})` : ''}`,
              )
              .join('\n')
          : 'No updates recorded on this host.',
        history,
      );
      return 0;
    }
    const registering = command === 'update' && first === 'register';
    const options = parseOptions(registering ? rest : args);
    if (registering) {
      const deployment = await detect(options);
      store.saveDeployment(deployment);
      print(`Registered ${deployment.type} installation.`, deployment);
      return 0;
    }
    let deployment = store.deployment();
    if (!deployment) {
      deployment = await detect(options);
      store.saveDeployment(deployment);
    }
    const dependencies = {
      store,
      target: targetFor(deployment),
      request: fetch,
      keys: TRUSTED_RELEASE_KEYS,
      log,
    };
    if (command === 'rollback') {
      const done = await rollback(
        {
          ...dependencies,
          confirm: (from, to, restores) =>
            confirmOnTerminal(
              `Roll back ${from} -> ${to}?${restores ? ' Data changed since the update will be LOST.' : ''}`,
              options.yes,
            ),
        },
        { restoreData: options.restoreData },
      );
      print(done ? `Rolled back to ${done.to}.` : 'Cancelled.', done ?? { cancelled: true });
      return 0;
    }
    if (options.channel && !options.check && !options.dryRun)
      await changeState((state) => {
        state.channel = options.channel!;
      });
    const selection = {
      channel: options.channel ?? readState().channel,
      version: options.version,
      dryRun: options.dryRun,
    };
    log('Checking for updates');
    if (options.check) {
      const { plan } = await check(dependencies, selection);
      print(describe(plan), plan);
      return 0;
    }
    const result = await update(
      {
        ...dependencies,
        confirm: async (plan) => {
          console.error(knownMessage(describe(plan)));
          return confirmOnTerminal('Install this update?', options.yes);
        },
      },
      selection,
    );
    const messages = {
      up_to_date: describe(result.plan),
      dry_run: `${describe(result.plan)}\n\nDry run: nothing was changed.`,
      cancelled: 'Cancelled. Nothing was changed.',
      succeeded: `✓ Updated ${result.plan.from} -> ${result.plan.to}. Verify: jamrelay status`,
    };
    print(messages[result.outcome], result);
    return 0;
  } catch (error) {
    const known = error instanceof UpdateError;
    const message = known
      ? error.message
      : 'The update command failed. Check permissions and disk space.';
    if (json) console.log(JSON.stringify({ error: known ? error.code : 'FAILED', message }));
    else {
      console.error(`✗ ${knownMessage(message)}`);
      if (!known || !['USAGE', 'CONFIRMATION_REQUIRED', 'RUN_ON_HOST'].includes(error.code))
        console.error(knownMessage('  For more detail run: jamrelay doctor'));
    }
    return known && error.code === 'USAGE' ? 2 : 1;
  }
}
