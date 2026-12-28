/** A first installation on a machine that only has Docker and the jamrelay command. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fail, info, ok, step } from '../cli/output.js';
import { isInteractive } from '../cli/ui/term.js';
import { UpdateError } from '../update/errors.js';
import { run } from '../update/exec.js';
import { IMAGE_REPOSITORY } from '../update/releases.js';
import { UpdateStore } from '../update/store.js';
import { APP_VERSION } from '../version.js';
import { attach, composeArgs, waitForHealth, type DockerDeployment } from './compose.js';

export const composeFile = (
  image: string,
) => `# Written by jamrelay setup. The update command keeps the image name and moves its tag.
services:
  jamrelay:
    image: jamrelay:current
    pull_policy: never
    command: ['start']
    restart: unless-stopped
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
    environment:
      JAMRELAY_INSTALL_MODE: docker
      JAMRELAY_DATA_DIR: /data
      JAMRELAY_HOST_PORT: '\${JAMRELAY_PORT:-5267}'
    ports: ['127.0.0.1:\${JAMRELAY_PORT:-5267}:5267']
    volumes: ['jamrelay-data:/data']
volumes:
  jamrelay-data:
# Source image: ${image}
`;

export async function install(args: string[]) {
  if (!isInteractive() && !args.includes('--yes')) {
    fail('No installation found. Run jamrelay setup in a terminal, or add --yes.');
    return 1;
  }
  const directory = resolve(
    process.env.JAMRELAY_DIR || (process.getuid?.() === 0 ? '/srv/jamrelay' : 'jamrelay'),
  );
  await run('docker', ['compose', 'version']).catch(() => {
    throw new UpdateError('NO_DOCKER', 'Docker with the Compose plugin is required.');
  });
  info(`No JamRelay deployment was found. A new one can be created in ${directory}.`);
  // The one-command installer has already shown the plan and asked.
  if (!args.includes('--yes') && process.env.JAMRELAY_INSTALLER !== '1') {
    const { promptConfirm } = await import('../cli/tui.js');
    if (!(await promptConfirm('Install JamRelay with Docker here?', 'Yes', 'No', true))) {
      info('Cancelled. Nothing was changed.');
      return 130;
    }
  }
  const file = join(directory, 'compose.yml');
  if (existsSync(file)) {
    fail(`${file} already exists. Start that deployment (docker compose up -d) and run again.`);
    return 1;
  }
  const image = process.env.JAMRELAY_IMAGE || `${IMAGE_REPOSITORY}:${APP_VERSION}`;
  // An image that is already here (air-gapped or locally built) is used as it is.
  await run('docker', ['image', 'inspect', image]).catch(async () => {
    step(`Downloading ${image}`);
    await run('docker', ['pull', image]);
  });
  await run('docker', ['tag', image, 'jamrelay:current']);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  writeFileSync(file, composeFile(image), { mode: 0o600 });
  const target: DockerDeployment = {
    type: 'docker',
    projectDirectory: directory,
    composeFiles: [file],
    project: 'jamrelay',
    service: 'jamrelay',
  };
  const terminal = isInteractive();
  const code = await attach(
    'docker',
    composeArgs(
      target,
      'run',
      '--rm',
      '--no-deps',
      ...(terminal ? [] : ['-T']),
      'jamrelay',
      'setup',
      ...args.filter((arg) => arg === '--yes'),
    ),
    directory,
  );
  if (code !== 0) {
    fail('Setup did not finish. The files are kept; run jamrelay setup again to resume.');
    new UpdateStore().saveDeployment(target);
    return code;
  }
  if (process.env.JAMRELAY_NO_START === '1') {
    new UpdateStore().saveDeployment(target);
    info('The server was not started. Start it with: jamrelay start');
    return 0;
  }
  step('Starting the server');
  await run('docker', composeArgs(target, 'up', '-d'), { cwd: directory });
  new UpdateStore().saveDeployment(target);
  if (!(await waitForHealth(target))) {
    fail('The server did not become healthy. See: jamrelay logs --errors');
    return 1;
  }
  ok(`JamRelay ${APP_VERSION} is installed and running.`);
  info(
    'Next: jamrelay connectivity, jamrelay connect provider spotify, jamrelay connect client chatgpt',
  );
  return 0;
}
