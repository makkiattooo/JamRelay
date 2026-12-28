// The built installer with the real JamRelay package: install, update, rollback, repair,
// uninstall and reinstall, with the real update engine and the real server.
//   node --import tsx scripts/e2e-installer.ts native
//   node --import tsx scripts/e2e-installer.ts docker    needs Docker and a registry:
//                                                        docker run -d -p 5000:5000 registry:2
// The two releases are this checkout with other version numbers, the key of this run and the
// address of a local server. Home directory, PATH entries and data are temporary.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { Machine, publicKey, ReleaseServer, windows } from '../tests/fixtures/installer.js';

const mode = process.argv[2];
if (mode !== 'native' && mode !== 'docker')
  throw new Error('Usage: e2e-installer.ts native|docker');
const image = 'localhost:5000/jamrelay-installer-e2e';
const [first, second] = ['90.0.0', '90.1.0'];
// npm leaves bundled dependencies out when it packs through a link, such as /var on macOS.
const work = realpathSync(mkdtempSync(join(tmpdir(), 'jamrelay-installer-e2e-')));

const sh = (command: string, args: string[], cwd?: string) =>
  execFileSync(command, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1e8 })
    .toString()
    .trim();
const npm = (args: string[], cwd?: string) =>
  windows
    ? sh(
        process.execPath,
        [join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), ...args],
        cwd,
      )
    : sh('npm', args, cwd);

function patch(file: string, changes: Array<[string, string]>) {
  let text = readFileSync(file, 'utf8');
  for (const [from, to] of changes) {
    assert.ok(text.includes(from), `${file} no longer contains ${from}`);
    text = text.replaceAll(from, to);
  }
  writeFileSync(file, text);
}

const release = await new ReleaseServer().start();
let machine: Machine | undefined;
let dockerStarted = false;

/** A release built from this checkout that trusts the test key and the local server. */
function build(version: string) {
  const directory = join(work, version);
  mkdirSync(directory);
  sh('tar', ['-xzf', join('..', packed), '--strip-components=1'], directory);
  patch(join(directory, 'package.json'), [[`"version": "${current}"`, `"version": "${version}"`]]);
  patch(join(directory, 'dist/update/releases.js'), [
    ['https://api.github.com/repos/makkiattooo/JamRelay/releases', `${release.url}/api`],
    ['https://github.com/makkiattooo/JamRelay/releases', `${release.url}/releases`],
    ['ghcr.io/makkiattooo/jamrelay', image],
  ]);
  writeFileSync(
    join(directory, 'dist/update/keys.js'),
    `export const TRUSTED_RELEASE_KEYS = [${JSON.stringify(publicKey)}];\n`,
  );
  npm(['pack', directory, '--ignore-scripts', '--silent', '--pack-destination', work]);
  return readFileSync(join(work, `jamrelay-${version}.tgz`));
}

function buildImage(version: string) {
  const context = join(work, `image-${version}`);
  mkdirSync(context);
  cpSync(join(work, version, 'dist'), join(context, 'dist'), { recursive: true });
  cpSync(join(work, version, 'package.json'), join(context, 'package.json'));
  writeFileSync(
    join(context, 'Dockerfile'),
    `FROM ${image}:base\nCOPY dist ./dist\nCOPY package.json ./\nLABEL org.opencontainers.image.version=${version}\n`,
  );
  sh('docker', ['build', '-q', '-t', `${image}:${version}`, context]);
  sh('docker', ['push', '-q', `${image}:${version}`]);
  const [found] = JSON.parse(sh('docker', ['image', 'inspect', `${image}:${version}`]));
  return { digest: (found.RepoDigests[0] as string).split('@')[1]! };
}

const health = async (port: number) =>
  (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as {
    status: string;
    version: string;
  };

console.log('== building two releases');
const current = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
npm(['pack', '--silent', '--pack-destination', work]);
const packed = `jamrelay-${current}.tgz`;
try {
  const packages = [build(first!), build(second!)];
  const images: Array<Record<string, unknown>> = [{}, {}];
  if (mode === 'docker') {
    // The project name and image tag of an installation are fixed: never touch a real one.
    const inUse = [
      sh('docker', ['ps', '-aq', '--filter', 'label=com.docker.compose.project=jamrelay']),
      sh('docker', ['volume', 'ls', '-q', '--filter', 'name=^jamrelay_jamrelay-data$']),
      sh('docker', ['image', 'ls', '-q', 'jamrelay:current']),
    ];
    assert.deepEqual(
      inUse,
      ['', '', ''],
      'This machine already has a JamRelay Docker installation.',
    );
    dockerStarted = true;
    sh('docker', ['build', '-q', '-t', `${image}:base`, '.']);
    images[0] = { image: buildImage(first!) };
    images[1] = { image: buildImage(second!) };
  }
  release.publish(first!, packages[0]!, images[0]);

  const m = (machine = await Machine.create(release, { image, space: true }));
  if (mode === 'docker') {
    const docker = sh(windows ? 'where' : 'which', ['docker']).split(/\r?\n/)[0]!;
    // Without the stand-in that hides Docker from the other tests.
    m.env.PATH = [
      ...m.env.PATH!.split(delimiter).filter((d) => d !== join(m.root, 'stubs')),
      dirname(docker),
    ].join(delimiter);
    m.env.DOCKER_CONFIG = process.env.DOCKER_CONFIG ?? join(homedir(), '.docker');
    m.env.JAMRELAY_DIR = join(m.root, 'compose');
  }
  const step = async (title: string, args: string[], expected: string, script?: string) => {
    console.log(`== ${title}`);
    const result = await m.run(args, { script });
    console.log(result.output.replace(/^/gm, '   '));
    assert.equal(result.code, 0, title);
    assert.ok(result.output.includes(expected), `${title}: "${expected}" expected`);
  };
  const cli = async (...args: string[]) => {
    const result = await m.cli(...args);
    assert.equal(result.code, 0, `jamrelay ${args.join(' ')}: ${result.output}`);
    return result.output.trim();
  };
  const running = async (version: string) => {
    const state = await health(m.port);
    assert.equal(state.status, 'ok');
    assert.equal(state.version, version);
    assert.equal(await cli('--version'), version, 'command and server have the same version');
  };
  const settings = () =>
    mode === 'native'
      ? readFileSync(m.config, 'utf8')
      : sh('docker', [
          'run',
          '--rm',
          '--entrypoint',
          'cat',
          '-v',
          'jamrelay_jamrelay-data:/data',
          `${image}:base`,
          '/data/jamrelay.env',
        ]);

  await step(
    'install',
    ['--yes', '--mode', mode, '--port', String(m.port)],
    'installed successfully',
  );
  await running(first!);
  const saved = settings();
  assert.match(saved, /TOKEN_ENCRYPTION_KEY=/);
  await step('install again', ['--yes'], 'is up to date');

  release.publish(second!, packages[1]!, images[1]);
  await step('update', ['--update', '--yes'], `${first} -> ${second}`);
  await running(second!);
  assert.equal(settings(), saved);

  await step('rollback', ['--rollback', '--yes'], first!);
  await running(first!);

  const program = mode === 'native' ? m.program() : join(m.installDir, 'cli');
  if (mode === 'native') await cli('stop');
  await rm(join(program, 'dist'), { recursive: true });
  await step('repair', ['--repair', '--yes'], 'was repaired');
  await running(first!);

  await step('uninstall', ['--yes'], 'was removed', 'uninstall');
  await assert.rejects(health(m.port));
  assert.equal(existsSync(m.launcher()), false);
  assert.equal(settings(), saved, 'settings survive');

  await step('reinstall', ['--yes', '--mode', mode], 'Server healthy');
  await running(second!);
  assert.equal(settings(), saved, 'settings are used again');

  await step(
    'delete everything',
    ['--purge', '--yes', '--confirm-purge'],
    'data was deleted',
    'uninstall',
  );
  assert.equal(existsSync(m.config), false);
  if (mode === 'docker')
    assert.equal(
      sh('docker', ['volume', 'ls', '-q', '--filter', 'name=^jamrelay_jamrelay-data$']),
      '',
    );
  console.log(`Installer end to end (${mode}): PASS`);
} finally {
  if (dockerStarted) {
    const ids = sh('docker', [
      'ps',
      '-aq',
      '--filter',
      'label=com.docker.compose.project=jamrelay',
    ]);
    if (ids) sh('docker', ['rm', '-f', ...ids.split(/\s+/)]);
    if (sh('docker', ['volume', 'ls', '-q', '--filter', 'name=^jamrelay_jamrelay-data$']))
      sh('docker', ['volume', 'rm', 'jamrelay_jamrelay-data']);
    if (sh('docker', ['image', 'ls', '-q', 'jamrelay:current']))
      sh('docker', ['image', 'rm', 'jamrelay:current']);
  }
  await machine?.destroy();
  await release.stop();
  await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
