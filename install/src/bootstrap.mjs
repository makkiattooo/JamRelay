// JamRelay installer, second stage. Built into install.sh, install.ps1 and the uninstallers by
// scripts/build-installers.ts; it needs Node.js and nothing else.
//
// It decides what to do, verifies the signed release and puts the program in place. Setup,
// updates, rollback and service control stay with the jamrelay command it installs.
import { spawn } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseEnv } from 'node:util';

const CONFIG = JSON.parse('@@CONFIG@@');
const TRANSLATIONS = JSON.parse('@@MESSAGES@@');

// Inherited settings must not switch certificate checks off.
delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;

const windows = process.platform === 'win32';
const root = process.getuid?.() === 0;
const home = homedir();

// ---------------------------------------------------------------- options

const VALUED = ['channel', 'mode', 'install-dir', 'version', 'port', 'offline'];
const SWITCHES = [
  'yes',
  'dry-run',
  'no-start',
  'no-setup',
  'no-modify-path',
  'repair',
  'update',
  'rollback',
  'restore-data',
  'uninstall',
  'purge',
  'confirm-purge',
  'verbose',
  'debug',
  'no-color',
];

class Problem extends Error {
  constructor(code, message, exit = 1) {
    super(message);
    this.code = code;
    this.exit = exit;
  }
}
const cancelled = () => new Problem('CANCELLED', t('Cancelled. Nothing was changed.'), 130);

function parse(args) {
  const found = {};
  for (let i = 0; i < args.length; i++) {
    const [, name, inline] = /^--([a-z-]+)(?:=([\s\S]*))?$/.exec(args[i]) ?? [];
    if (SWITCHES.includes(name) && inline === undefined) found[name] = true;
    else if (VALUED.includes(name)) {
      const value = inline ?? args[++i];
      if (!value || value.startsWith('--'))
        throw new Problem('USAGE', t('Option {0} needs a value.', `--${name}`), 2);
      found[name] = value;
    } else throw new Problem('USAGE', t('Unknown option: {0}', args[i]), 2);
  }
  const oneOf = (name, allowed) => {
    if (found[name] && !allowed.includes(found[name]))
      throw new Problem('USAGE', `--${name}: ${allowed.join(' | ')}`, 2);
  };
  oneOf('channel', ['stable', 'beta', 'nightly']);
  oneOf('mode', ['auto', 'docker', 'native', 'repair', 'cli-only', 'offline']);
  if (found.version) {
    found.version = found.version.replace(/^v/, '');
    if (!semver(found.version)) throw new Problem('USAGE', '--version: 1.2.3', 2);
  }
  if (found.port && !(/^\d{1,5}$/.test(found.port) && +found.port > 0 && +found.port < 65536))
    throw new Problem('USAGE', '--port: 1-65535', 2);
  if (found.mode === 'repair') found.repair = true;
  if (found.mode === 'offline')
    found.offline ??= process.env.JAMRELAY_BOOT_SCRIPT_DIR || process.cwd();
  if (found.offline) found.offline = resolve(found.offline);
  if (['repair', 'offline'].includes(found.mode)) delete found.mode;
  if (found.mode === 'auto') delete found.mode;
  if (process.env.JAMRELAY_BOOT_ACTION === 'uninstall') found.uninstall = true;
  const actions = ['uninstall', 'rollback', 'update', 'repair'].filter((name) => found[name]);
  if (actions.length > 1)
    throw new Problem('USAGE', actions.map((name) => `--${name}`).join(' / '), 2);
  if (found.purge && !found.uninstall) throw new Problem('USAGE', '--purge: --uninstall', 2);
  return { ...found, action: actions[0] ?? 'install' };
}

// ---------------------------------------------------------------- language and output

const LANGUAGES = ['pl', 'de', 'fr', 'es'];
const locale =
  [
    process.env.JAMRELAY_LANGUAGE,
    process.env.LC_ALL,
    process.env.LC_MESSAGES,
    process.env.LANG,
    Intl.DateTimeFormat().resolvedOptions().locale,
  ].find(Boolean) ?? 'en';
const language = LANGUAGES.indexOf(locale.toLowerCase().split(/[-_.@]/)[0]);

function t(message, ...values) {
  const text = language < 0 ? message : (TRANSLATIONS[message]?.[language] ?? message);
  return text.replace(/\{(\d)\}/g, (_, index) => String(values[index] ?? ''));
}

const rawArgs = process.argv.slice(2);
const colors =
  process.stdout.isTTY &&
  !rawArgs.includes('--no-color') &&
  process.env.NO_COLOR === undefined &&
  process.env.TERM !== 'dumb';
const paint = (code, text) => (colors ? `\u001b[${code}m${text}\u001b[0m` : text);
const ok = (text) => console.log(`${paint(32, '✓')} ${text}`);
const note = (text) => console.log(`${paint(33, '!')} ${text}`);
const step = (text) => console.log(`${paint(2, '›')} ${text}`);
const fail = (text) => console.error(`${paint(31, '✗')} ${text}`);
const detail = (text) => {
  if (rawArgs.includes('--verbose') || rawArgs.includes('--debug'))
    console.error(paint(2, `  ${text}`));
};

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

async function ask(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl+C or a closed terminal ends the question; without this the promise never settles.
  const closed = new Promise((_, reject) => terminal.once('close', () => reject(cancelled())));
  closed.catch(() => undefined);
  try {
    return (await Promise.race([terminal.question(question), closed])).trim();
  } finally {
    terminal.close();
  }
}

/** `--yes` answers ordinary questions. Deleting data and raising privileges never use this. */
async function confirm(question, options, fallback = true) {
  if (options.yes) return true;
  if (!interactive)
    throw new Problem(
      'CONFIRMATION_REQUIRED',
      t('No terminal to ask on. Run again with --yes to confirm.'),
    );
  const answer = (await ask(`${question} ${fallback ? t('[Y/n]') : t('[y/N]')} `)).toLowerCase();
  if (!answer) return fallback;
  return ['y', 'yes', 't', 'tak', 'j', 'ja', 'o', 'oui', 's', 'si', 'sí'].includes(answer);
}

// ---------------------------------------------------------------- places

const configBase = windows
  ? join(process.env.APPDATA || home, 'JamRelay')
  : process.platform === 'darwin'
    ? join(home, 'Library', 'Application Support', 'JamRelay')
    : join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'jamrelay');
/** The same defaults as src/runtime/installation.ts and src/update/store.ts. */
const places = {
  config: resolve(process.env.JAMRELAY_CONFIG_PATH || join(configBase, 'jamrelay.env')),
  data: resolve(
    process.env.JAMRELAY_DATA_DIR ||
      (process.platform === 'linux'
        ? join(process.env.XDG_DATA_HOME || join(home, '.local', 'share'), 'jamrelay')
        : join(configBase, 'data')),
  ),
  updates:
    process.env.JAMRELAY_UPDATE_DIR ||
    (windows
      ? join(configBase, 'updates')
      : join(process.env.XDG_STATE_HOME || join(home, '.local', 'state'), 'jamrelay', 'updates')),
  cache: windows
    ? join(process.env.LOCALAPPDATA || home, 'JamRelay', 'Cache')
    : process.platform === 'darwin'
      ? join(home, 'Library', 'Caches', 'JamRelay')
      : join(process.env.XDG_CACHE_HOME || join(home, '.cache'), 'jamrelay'),
};
const stateDirectory = windows
  ? configBase
  : join(process.env.XDG_STATE_HOME || join(home, '.local', 'state'), 'jamrelay');
const receiptPath = join(stateDirectory, 'install.json');
const composeDirectory =
  process.env.JAMRELAY_DIR || (root ? '/srv/jamrelay' : join(configBase, 'docker'));

const defaultDirectory = windows
  ? join(process.env.LOCALAPPDATA || home, 'Programs', 'JamRelay')
  : root
    ? '/usr/local/lib/jamrelay'
    : join(home, '.local', 'lib', 'jamrelay');
const binFor = (directory) =>
  windows ? join(directory, 'bin') : root ? '/usr/local/bin' : join(home, '.local', 'bin');
const launcherName = windows ? 'jamrelay.cmd' : 'jamrelay';
/** npm's own layout below a prefix, so `jamrelay update` replaces the program in place. */
const programTop = windows ? 'node_modules' : 'lib';
const nativeProgram = (directory) =>
  windows
    ? join(directory, 'node_modules', 'jamrelay')
    : join(directory, 'lib', 'node_modules', 'jamrelay');

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
};
const text = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};
const settings = () => {
  try {
    return parseEnv(text(places.config));
  } catch {
    return {};
  }
};
function writeAtomic(path, content, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, content, { mode, flag: 'wx' });
    chmodSync(temporary, mode);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

// ---------------------------------------------------------------- processes

/** Runs a program without a shell and returns its output. */
function run(command, args, options = {}) {
  detail(`${command} ${args.join(' ')}`);
  return new Promise((done, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? home,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 15 * 60_000);
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', () => {
      clearTimeout(timer);
      reject(new Problem('COMMAND_MISSING', t('{0} is not installed or not on PATH.', command)));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return done(stdout.trim());
      const tail = (stderr.trim() || stdout.trim()).split('\n').slice(-6).join('\n');
      reject(new Problem('COMMAND_FAILED', `${basename(command)} ${args[0] ?? ''}: ${tail}`));
    });
  });
}
const attempt = (command, args, options) => run(command, args, options).catch(() => undefined);

let attached = 0;
/** Hands the terminal to another program and returns its exit code. */
function attach(command, args, options = {}) {
  detail(`${command} ${args.join(' ')}`);
  attached++;
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? home,
      env: { ...process.env, ...options.env },
      stdio: 'inherit',
    });
    const finish = (code) => {
      attached--;
      done(code);
    };
    child.on('error', () => finish(127));
    child.on('close', (code) => finish(code ?? 130));
  });
}

function which(name) {
  const names = windows ? [`${name}.exe`, `${name}.cmd`, name] : [name];
  for (const directory of (process.env.PATH ?? '').split(delimiter).filter(Boolean))
    for (const candidate of names) {
      const path = join(directory, candidate);
      try {
        if (!statSync(path).isFile()) continue;
        if (!windows) accessSync(path, constants.X_OK);
        return path;
      } catch {
        // not here
      }
    }
  return undefined;
}

/** npm's JavaScript entry point next to this Node.js; avoids cmd.exe and its quoting. */
function npmEntry() {
  const base = dirname(process.execPath);
  const candidates = windows
    ? [join(base, 'node_modules', 'npm', 'bin', 'npm-cli.js')]
    : [join(base, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')];
  const command = which('npm');
  if (command) {
    if (windows) candidates.push(join(dirname(command), 'node_modules/npm/bin/npm-cli.js'));
    else candidates.push(realpathSync(command));
  }
  const entry = candidates.find((path) => path.endsWith('.js') && existsSync(path));
  if (!entry) throw new Problem('NO_NPM', t('{0} is not installed or not on PATH.', 'npm'));
  return entry;
}
const npm = (args, options) => run(process.execPath, [npmEntry(), ...args], options);

// ---------------------------------------------------------------- versions and releases

function semver(value) {
  const found = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(value ?? '');
  return found && { numbers: found.slice(1, 4).map(Number), pre: found[4]?.split('.') };
}
function compare(a, b) {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x.numbers[i] !== y.numbers[i]) return x.numbers[i] - y.numbers[i];
  if (!x.pre || !y.pre) return (x.pre ? 0 : 1) - (y.pre ? 0 : 1);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === q) continue;
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const [m, n] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (m && n) return Number(p) - Number(q);
    if (m !== n) return m ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

async function get(url) {
  let response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': 'JamRelay-Installer', Accept: '*/*' },
      signal: AbortSignal.timeout(10 * 60_000),
    });
  } catch (error) {
    detail(`${url}: ${error.cause?.code ?? error.message}`);
    throw new Problem(
      'NETWORK',
      t('GitHub could not be reached. Check the network connection and proxy settings.'),
    );
  }
  if (response.status === 403 || response.status === 429)
    throw new Problem('RATE_LIMITED', t('GitHub limits requests right now. Try again later.'));
  if (!response.ok) {
    await response.body?.cancel();
    const error = new Problem('HTTP', t('GitHub answered {0} for {1}.', response.status, url));
    error.status = response.status;
    throw error;
  }
  return response;
}

const channelOf = (version) => {
  const tag = semver(version).pre?.[0];
  return !tag ? 'stable' : tag === 'nightly' ? 'nightly' : 'beta';
};

/** Base address of a published release; drafts and branches are never a source. */
async function releaseBase({ channel, version }) {
  if (version) return `${CONFIG.releases}/download/v${version}`;
  if (channel === 'stable') return `${CONFIG.releases}/latest/download`;
  const rank = { stable: 0, beta: 1, nightly: 2 };
  const list = await (await get(`${CONFIG.api}?per_page=100`)).json();
  const versions = (Array.isArray(list) ? list : [])
    .filter((release) => !release.draft)
    .map((release) => String(release.tag_name).replace(/^v/, ''))
    .filter((candidate) => semver(candidate) && rank[channelOf(candidate)] <= rank[channel])
    .sort(compare);
  if (!versions.length) throw new Problem('NO_RELEASE', t('No published release was found.'));
  return `${CONFIG.releases}/download/v${versions.at(-1)}`;
}

function checkManifest(raw, signature) {
  const valid = CONFIG.keys.some((key) => {
    try {
      return verify(null, raw, createPublicKey(key), Buffer.from(signature.trim(), 'base64'));
    } catch {
      return false;
    }
  });
  if (!valid)
    throw new Problem(
      'BAD_SIGNATURE',
      t('The release signature is not valid. Nothing was installed.'),
    );
  let manifest;
  try {
    manifest = JSON.parse(raw.toString('utf8'));
  } catch {
    manifest = undefined;
  }
  if (
    manifest?.schemaVersion !== 1 ||
    !semver(manifest.version) ||
    !/^sha256:[a-f0-9]{64}$/.test(manifest.image?.digest) ||
    !/^[a-zA-Z0-9._-]+\.tgz$/.test(manifest.npm?.file) ||
    !/^[a-f0-9]{64}$/.test(manifest.npm?.sha256) ||
    !Number.isSafeInteger(manifest.npm?.size)
  )
    throw new Problem('BAD_METADATA', t('The release manifest is not understood.'));
  return manifest;
}

/** The authenticated manifest of the wanted release, from GitHub or a local directory. */
async function findRelease(options) {
  const channel = options.channel ?? savedChannel();
  let release;
  if (options.offline) {
    const [manifest, signature] = ['manifest.json', 'manifest.json.sig'].map((name) =>
      join(options.offline, name),
    );
    if (!existsSync(manifest) || !existsSync(signature))
      throw new Problem(
        'NO_ARTIFACTS',
        t('{0} must contain manifest.json, manifest.json.sig and the package.', options.offline),
      );
    release = {
      directory: options.offline,
      manifest: checkManifest(readFileSync(manifest), text(signature)),
    };
  } else {
    const base = await releaseBase({ channel, version: options.version });
    const part = async (name) => {
      try {
        const response = await get(`${base}/${name}`);
        const data = Buffer.from(await response.arrayBuffer());
        if (data.length > 100_000) throw new Problem('BAD_METADATA', name);
        return data;
      } catch (error) {
        if (error.status !== 404) throw error;
        throw new Problem(
          'UNSIGNED_RELEASE',
          t('This release does not exist or is not signed, so it cannot be installed.'),
        );
      }
    };
    const raw = await part('manifest.json');
    const manifest = checkManifest(raw, (await part('manifest.json.sig')).toString('utf8'));
    release = { base: `${CONFIG.releases}/download/v${manifest.version}`, manifest };
  }
  // An old signed manifest served under a new name must not pass for the requested version.
  if (options.version && release.manifest.version !== options.version)
    throw new Problem('BAD_METADATA', t('The release manifest is not understood.'));
  if (!options.version && channelRank(release.manifest.version) > channelRank(channel))
    throw new Problem('BAD_METADATA', t('The release manifest is not understood.'));
  return release;
}
const channelRank = (value) =>
  ['stable', 'beta', 'nightly'].indexOf(semver(value) ? channelOf(value) : value);
const savedChannel = () => {
  const saved = readJson(join(dirname(places.config), 'cli-state.json'))?.channel;
  return ['stable', 'beta', 'nightly'].includes(saved) ? saved : 'stable';
};

/** Copies the package to `directory` and rejects it unless it is exactly the signed file. */
async function fetchPackage({ base, directory, manifest }, target) {
  const { file, sha256, size } = manifest.npm;
  const path = join(target, file);
  if (directory) {
    if (!existsSync(join(directory, file)))
      throw new Problem('NO_ARTIFACTS', t('{0} is missing.', join(directory, file)));
    copyFileSync(join(directory, file), path);
  } else {
    const response = await get(`${base}/${file}`);
    const chunks = [];
    let received = 0;
    try {
      for await (const chunk of response.body) {
        received += chunk.length;
        if (received > size) break;
        chunks.push(chunk);
      }
    } catch {
      throw new Problem('NETWORK', t('The download was interrupted. Run the installer again.'));
    }
    writeFileSync(path, Buffer.concat(chunks), { mode: 0o600, flag: 'wx' });
  }
  const data = readFileSync(path);
  if (data.length !== size || createHash('sha256').update(data).digest('hex') !== sha256)
    throw new Problem(
      'CORRUPT_ARTIFACT',
      t('The package does not match the signed manifest. Nothing was installed.'),
    );
  return path;
}

// ---------------------------------------------------------------- existing installations

const isPackage = (directory) =>
  readJson(join(directory, 'package.json'))?.name === 'jamrelay' &&
  existsSync(join(directory, 'dist', 'cli.js'));
const versionOf = (directory) => readJson(join(directory, 'package.json'))?.version;

/** What a `jamrelay` command found on this machine belongs to. */
function inspectCommand(path) {
  const content = statSync(path).size < 20_000 ? text(path) : '';
  const managed = /JamRelay installer: (native|docker) (.+)/.exec(content);
  if (managed) {
    const directory = windows ? resolve(dirname(path), '..') : managed[2].trim();
    return {
      method: managed[1],
      managed: true,
      directory,
      launcher: path,
      program: managed[1] === 'docker' ? join(directory, 'cli') : nativeProgram(directory),
    };
  }
  // Written by scripts/install-host-cli.sh.
  const host = /JAMRELAY_CLI_HOME:-([^}]+)\}/.exec(content);
  if (host) return { method: 'docker', launcher: path, program: host[1] };
  const beside = join(dirname(path), 'node_modules', 'jamrelay');
  let program = windows && existsSync(beside) ? realpathSync(beside) : undefined;
  if (!program) {
    const real = realpathSync(path);
    if (/[\\/]dist[\\/]cli\.js$/.test(real)) program = resolve(dirname(real), '..');
  }
  if (!program || versionOf(program) === undefined) return undefined;
  return {
    method: existsSync(join(program, '.git')) ? 'source' : 'npm',
    launcher: path,
    program,
  };
}

async function dockerState() {
  if (!which('docker')) return { installed: false };
  const server = await attempt('docker', ['info', '--format', '{{.ServerVersion}}'], {
    timeoutMs: 20_000,
  });
  const compose = await attempt('docker', ['compose', 'version', '--short']);
  return { installed: true, ready: Boolean(server), compose: Boolean(compose), server };
}

/** JamRelay Compose services on this machine, from the labels of image and Compose. */
async function findContainers() {
  const ids = await attempt('docker', [
    'ps',
    '-a',
    '-q',
    '--filter',
    'label=org.opencontainers.image.title=JamRelay',
    '--filter',
    'label=com.docker.compose.service',
  ]);
  if (!ids) return [];
  const found = JSON.parse(await run('docker', ['inspect', ...ids.split(/\s+/)]));
  return found
    .filter((item) => item.Config.Labels['com.docker.compose.oneoff'] !== 'True')
    .map((item) => ({
      id: item.Id,
      project: item.Config.Labels['com.docker.compose.project'],
      version: item.Config.Labels['org.opencontainers.image.version'],
      running: Boolean(item.State?.Running),
    }));
}

async function detect(docker) {
  let found;
  const receipt = readJson(receiptPath);
  if (receipt?.schema === 1 && isAbsolute(receipt.installDir ?? ''))
    found = {
      method: receipt.method,
      managed: true,
      directory: receipt.installDir,
      launcher: receipt.launcher,
      program:
        receipt.method === 'docker'
          ? join(receipt.installDir, 'cli')
          : nativeProgram(receipt.installDir),
    };
  if (!found) {
    const commands = [
      which('jamrelay'),
      ...(windows ? [] : [join(home, '.local/bin/jamrelay'), '/usr/local/bin/jamrelay']),
      join(binFor(defaultDirectory), launcherName),
    ];
    for (const path of commands.filter((item) => item && existsSync(item))) {
      found = inspectCommand(path);
      if (found) break;
    }
  }
  if (!found) {
    // Installed with npm, but its directory is not on PATH.
    const globalRoot = await npm(['root', '-g']).catch(() => undefined);
    const program = globalRoot && join(globalRoot, 'jamrelay');
    if (program && existsSync(program))
      found = {
        method: existsSync(join(realpathSync(program), '.git')) ? 'source' : 'npm',
        program: realpathSync(program),
      };
  }
  const registered = readJson(join(places.updates, 'deployment.json'));
  const containers = docker.ready ? await findContainers() : [];
  if (containers.length > 1 && registered?.type !== 'docker')
    throw new Problem(
      'AMBIGUOUS',
      t(
        'Several JamRelay containers exist ({0}). Keep one, then run the installer again.',
        containers.map((item) => item.project).join(', '),
      ),
    );
  if (registered?.type === 'docker' || containers.length) {
    const container =
      containers.find((item) => item.project === registered?.project) ?? containers[0];
    if (found?.method === 'native' || found?.method === 'npm') {
      // The npm program can manage a container too; the deployment decides.
      found = { ...found, commandMethod: found.method };
    }
    found = { ...found, method: 'docker', container, registered };
  }
  if (!found) return undefined;
  found.version = found.program && isPackage(found.program) ? versionOf(found.program) : undefined;
  found.broken = !found.version;
  return found;
}

/** The installed command, run by this Node.js with the environment its launcher sets. */
function command(installation) {
  const entry = join(installation.program, 'dist', 'cli.js');
  const env = {
    ...(installation.method === 'docker' ? { JAMRELAY_HOST: '1' } : {}),
    ...(installation.method === 'native' || installation.commandMethod === 'native'
      ? { npm_config_prefix: installation.directory }
      : {}),
    ...(installation.method === 'native' ? { JAMRELAY_CONFIG_PATH: places.config } : {}),
    ...(rawArgs.includes('--no-color') ? { NO_COLOR: '1' } : {}),
    npm_execpath: npmEntry(),
    PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ''}`,
  };
  // A checkout keeps its settings in its own directory.
  const cwd = installation.method === 'source' ? installation.program : home;
  return {
    run: (args, extra) => run(process.execPath, [entry, ...args], { cwd, env: { ...env, ...extra } }),
    attach: (args, extra) =>
      attach(process.execPath, [entry, ...args], { cwd, env: { ...env, ...extra } }),
  };
}

// ---------------------------------------------------------------- changes on disk

const cleanups = [];
function cleanup() {
  while (cleanups.length)
    try {
      cleanups.pop()();
    } catch (error) {
      detail(`cleanup: ${error.message}`);
    }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};
/** One installer at a time. The lock of a process that died is taken over. */
function lock() {
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  const path = join(stateDirectory, 'install.lock');
  for (let tries = 0; ; tries++)
    try {
      writeFileSync(path, String(process.pid), { flag: 'wx', mode: 0o600 });
      cleanups.push(() => rmSync(path, { force: true }));
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = Number(text(path));
      // An empty file is a lock that is being written right now.
      const fresh = existsSync(path) && Date.now() - statSync(path).mtimeMs < 5000;
      if (tries > 2 || (owner ? alive(owner) : fresh))
        throw new Problem('LOCKED', t('Another JamRelay installer is already running.'));
      rmSync(path, { force: true });
    }
}

function workspace() {
  const directory = mkdtempSync(join(tmpdir(), 'jamrelay-install-')); // private: mode 0700
  cleanups.push(() => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }));
  return directory;
}

function requireWritable(directory) {
  let parent = directory;
  while (!existsSync(parent)) parent = dirname(parent);
  try {
    accessSync(parent, constants.W_OK);
    if (!statSync(parent).isDirectory()) throw new Error('not a directory');
  } catch {
    throw new Problem(
      'NO_PERMISSION',
      t('No permission to write to {0}. Choose another place with --install-dir.', directory),
    );
  }
}

/** Completes or undoes a replacement that a crash cut in half. */
function recoverSwap(directory) {
  for (const name of [programTop, 'cli']) {
    const [current, old] = [join(directory, name), join(directory, `${name}.old`)];
    if (existsSync(old))
      if (existsSync(current)) rmSync(old, { recursive: true, force: true, maxRetries: 3 });
      else renameSync(old, current);
  }
  if (existsSync(directory))
    for (const name of readdirSync(directory).filter((item) => /^\.staging-\d+$/.test(item)))
      rmSync(join(directory, name), { recursive: true, force: true, maxRetries: 3 });
}
function swap(staged, target) {
  const old = `${target}.old`;
  rmSync(old, { recursive: true, force: true, maxRetries: 3 });
  const replaces = existsSync(target);
  mkdirSync(dirname(target), { recursive: true });
  if (replaces) renameSync(target, old);
  try {
    renameSync(staged, target);
  } catch (error) {
    if (replaces) renameSync(old, target);
    throw error;
  }
  rmSync(old, { recursive: true, force: true, maxRetries: 3 });
}

/** Unpacks the verified package next to its final place and proves that it runs. */
async function stage(directory, release, options) {
  const packagePath = await fetchPackage(release, workspace());
  ok(t('Package integrity verified (SHA-256)'));
  const staging = join(directory, `.staging-${process.pid}`);
  mkdirSync(staging, { recursive: true });
  cleanups.push(() => {
    rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
    removeEmpty(directory);
  });
  if (options.offline && !release.manifest.npm.bundled)
    throw new Problem(
      'NOT_SELF_CONTAINED',
      t('Release {0} needs packages from the npm registry and cannot be installed offline.', release.manifest.version),
    );
  step(t('Installing the program'));
  await npm([
    'install',
    '-g',
    '--prefix',
    staging,
    '--cache',
    join(staging, '.npm-cache'),
    // A self-contained package must not fetch anything the signature does not cover.
    ...(release.manifest.npm.bundled ? ['--offline'] : []),
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--no-update-notifier',
    '--loglevel=error',
    packagePath,
  ]);
  const program = nativeProgram(staging);
  const reported = await run(process.execPath, [join(program, 'dist', 'cli.js'), '--version']);
  if (reported !== release.manifest.version)
    throw new Problem('CORRUPT_ARTIFACT', t('The installed program does not start.'));
  return { staging, program };
}

async function installProgram(method, directory, release, options) {
  const { staging, program } = await stage(directory, release, options);
  if (method === 'docker') swap(program, join(directory, 'cli'));
  else swap(join(staging, programTop), join(directory, programTop));
}

/** The host command of a container that already runs: exactly the program inside it. */
async function programFromContainer(directory, container) {
  const staging = join(directory, `.staging-${process.pid}`);
  mkdirSync(staging, { recursive: true });
  cleanups.push(() => rmSync(staging, { recursive: true, force: true, maxRetries: 3 }));
  await run('docker', ['cp', `${container.id}:/app/.`, join(staging, 'cli')]);
  if (!existsSync(join(staging, 'cli', 'dist', 'host', 'router.js'))) return false;
  swap(join(staging, 'cli'), join(directory, 'cli'));
  return true;
}

const quote = (value) => `'${value.replaceAll("'", `'\\''`)}'`;

function checkLauncher(directory) {
  const path = join(binFor(directory), launcherName);
  if (existsSync(path) && !inspectCommand(path) && !text(path).includes('JamRelay'))
    throw new Problem(
      'PATH_CONFLICT',
      t('{0} exists and is not part of JamRelay. Move it away first.', path),
    );
  return path;
}

function writeLauncher(method, directory) {
  const path = checkLauncher(directory);
  const privateNode = process.env.JAMRELAY_BOOT_RUNTIME; // directory name below runtime/
  let content;
  if (windows) {
    const nodePath = privateNode ? `%~dp0..\\runtime\\${privateNode}\\node.exe` : process.execPath;
    content = [
      '@echo off',
      // The path is for people; the program is found relative to this file.
      `rem JamRelay installer: ${method} ${/^[\x20-\x7e]+$/.test(directory) ? directory : '-'}`,
      'setlocal',
      // cmd.exe reads this file in the OEM code page: only ASCII paths can be written into it.
      `set "JAMRELAY_NODE=${/^[\x20-\x7e]+$/.test(nodePath) ? nodePath : 'node'}"`,
      'if not exist "%JAMRELAY_NODE%" set "JAMRELAY_NODE=node"',
      ...(privateNode ? [`set "PATH=%~dp0..\\runtime\\${privateNode};%PATH%"`] : []),
      ...(method === 'docker'
        ? ['set "JAMRELAY_HOST=1"']
        : [
            'for %%I in ("%~dp0..") do set "npm_config_prefix=%%~fI"',
            'if not defined JAMRELAY_CONFIG_PATH set "JAMRELAY_CONFIG_PATH=%APPDATA%\\JamRelay\\jamrelay.env"',
          ]),
      `"%JAMRELAY_NODE%" "%~dp0..\\${method === 'docker' ? 'cli' : 'node_modules\\jamrelay'}\\dist\\cli.js" %*`,
      '',
    ].join('\r\n');
  } else {
    const nodePath = privateNode ? join(directory, 'runtime', privateNode, 'bin/node') : process.execPath;
    const configDefault =
      process.platform === 'darwin'
        ? '$HOME/Library/Application Support/JamRelay/jamrelay.env'
        : '${XDG_CONFIG_HOME:-$HOME/.config}/jamrelay/jamrelay.env';
    content = [
      '#!/bin/sh',
      `# JamRelay installer: ${method} ${directory}`,
      'set -eu',
      `home=${quote(directory)}`,
      `node=${quote(nodePath)}`,
      ...(root
        ? [
            '# A system-wide installation has one shared state and is managed as root.',
            'case "${1:-}" in',
            '  --version | -v | --help | -h | help | completion) ;;',
            '  *) [ "$(id -u)" -eq 0 ] || exec sudo -- "$0" "$@" ;;',
            'esac',
          ]
        : []),
      '[ -x "$node" ] || node=$(command -v node) || {',
      "  echo 'jamrelay: Node.js is missing. Run the JamRelay installer with --repair.' >&2",
      '  exit 127',
      '}',
      ...(privateNode ? ['PATH="$(dirname "$node"):$PATH"', 'export PATH'] : []),
      ...(method === 'docker'
        ? ['JAMRELAY_HOST=1', 'export JAMRELAY_HOST']
        : [
            '# Updates replace the program here, not in the global npm directory.',
            'npm_config_prefix=$home',
            `: "\${JAMRELAY_CONFIG_PATH:=${configDefault}}"`,
            'export npm_config_prefix JAMRELAY_CONFIG_PATH',
          ]),
      `exec "$node" "$home/${method === 'docker' ? 'cli' : 'lib/node_modules/jamrelay'}/dist/cli.js" "$@"`,
      '',
    ].join('\n');
  }
  detail(`launcher ${path}`);
  writeAtomic(path, content, 0o755);
  return path;
}

// ---------------------------------------------------------------- PATH and completion

const BLOCK = /\n?# >>> jamrelay >>>[\s\S]*?# <<< jamrelay <<<\n?/;
const shellFile = () => {
  const shell = basename(process.env.SHELL ?? '');
  if (shell === 'zsh') return join(process.env.ZDOTDIR || home, '.zshrc');
  if (shell === 'bash')
    return join(home, process.platform === 'darwin' ? '.bash_profile' : '.bashrc');
  return join(home, '.profile');
};
const fishPath = join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'fish');

/** Files that offer the command and its completion; returns those outside the directory. */
async function integrateShell(installation, options) {
  const bin = dirname(installation.launcher);
  const files = [];
  const cli = command(installation);
  const completion = async (shell, path) => {
    const script = await cli.run(['completion', shell]).catch(() => undefined);
    if (!script) return false;
    try {
      writeAtomic(path, `${script}\n`);
      return true;
    } catch (error) {
      detail(`completion ${path}: ${error.message}`);
      return false;
    }
  };
  if (windows) {
    await completion('powershell', join(installation.directory, 'completion.ps1'));
    return files;
  }
  const bash = root
    ? '/etc/bash_completion.d/jamrelay'
    : join(
        process.env.XDG_DATA_HOME || join(home, '.local', 'share'),
        'bash-completion/completions/jamrelay',
      );
  if (await completion('bash', bash)) files.push(bash);
  const zsh = join(installation.directory, 'completion.zsh');
  const hasZsh = await completion('zsh', zsh);
  if (existsSync(fishPath)) {
    const fish = join(fishPath, 'completions', 'jamrelay.fish');
    if (await completion('fish', fish)) files.push(fish);
  }
  if (options['no-modify-path']) return files;
  const onPath = (process.env.PATH ?? '').split(delimiter).includes(bin);
  const file = shellFile();
  const lines = [
    ...(onPath ? [] : [`case ":$PATH:" in *:${quote(bin)}:*) ;; *) PATH=${quote(bin)}:$PATH; export PATH ;; esac`]),
    ...(hasZsh && file.endsWith('.zshrc') ? [`[ -r ${quote(zsh)} ] && . ${quote(zsh)}`] : []),
  ];
  if (!onPath && existsSync(fishPath)) {
    const fish = join(fishPath, 'conf.d', 'jamrelay.fish');
    writeAtomic(fish, `# JamRelay installer\nfish_add_path ${quote(bin)}\n`);
    files.push(fish);
  }
  const before = text(file);
  const block = lines.length
    ? `\n# >>> jamrelay >>>\n${lines.join('\n')}\n# <<< jamrelay <<<\n`
    : '';
  // Once written the block stays: a later run sees the directory on PATH because of it.
  if (block && !BLOCK.test(before)) writeFileSync(file, before + block);
  return files;
}

function saveReceipt(installation, files) {
  const previous = readJson(receiptPath);
  writeAtomic(
    receiptPath,
    `${JSON.stringify(
      {
        schema: 1,
        installDir: installation.directory,
        method: installation.method,
        launcher: installation.launcher,
        shellFile: windows ? undefined : shellFile(),
        files: [...new Set([...(previous?.files ?? []), ...files])],
        installedAt: previous?.installedAt ?? new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    0o600,
  );
}

/** The PowerShell stage owns the registry; it learns here which directory PATH needs. */
function reportToShell(value) {
  if (process.env.JAMRELAY_BOOT_RESULT)
    writeFileSync(process.env.JAMRELAY_BOOT_RESULT, JSON.stringify(value));
}

/** Everything around the program files: command, completion, receipt, old runtimes. */
async function finishFiles(installation, options) {
  // A command installed on its own may manage a container; its files stay where they are.
  const method = installation.commandMethod ?? installation.method;
  installation.launcher = writeLauncher(method, installation.directory);
  const files = await integrateShell(installation, options);
  saveReceipt({ ...installation, method }, files);
  reportToShell({ bin: dirname(installation.launcher), action: 'add' });
  const runtimes = join(installation.directory, 'runtime');
  if (process.env.JAMRELAY_BOOT_RUNTIME && existsSync(runtimes))
    for (const name of readdirSync(runtimes))
      if (name !== process.env.JAMRELAY_BOOT_RUNTIME)
        try {
          rmSync(join(runtimes, name), { recursive: true, force: true });
        } catch {
          // a running server still uses it; the next run removes it
        }
}

// ---------------------------------------------------------------- checks around the server

const port = (options) =>
  Number(options.port ?? process.env.PORT ?? settings().PORT ?? process.env.JAMRELAY_PORT ?? 5267);
const healthAt = async (number) => {
  try {
    const response = await fetch(`http://127.0.0.1:${number}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    const body = await response.json();
    return body && typeof body.status === 'string' && body.version ? body : undefined;
  } catch {
    return undefined;
  }
};
const portFree = (number) =>
  new Promise((done) => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen(number, '127.0.0.1', () => server.close(() => done(true)));
  });

async function choosePort(options) {
  let wanted = port(options);
  for (;;) {
    if (await portFree(wanted)) return wanted;
    if (await healthAt(wanted))
      throw new Problem(
        'ALREADY_RUNNING',
        t(
          'A JamRelay server this installer did not find already answers on port {0}. Stop it first; no second installation was created.',
          wanted,
        ),
      );
    let next = wanted + 1;
    while (next < 65536 && !(await portFree(next))) next++;
    if (!interactive || options.yes)
      throw new Problem(
        'PORT_IN_USE',
        t('Port {0} is used by another program. Choose another one, for example --port {1}.', wanted, next),
      );
    note(t('Port {0} is used by another program.', wanted));
    const answer = await ask(`${t('Port')} [${next}]: `);
    wanted = /^\d{1,5}$/.test(answer) && +answer > 0 && +answer < 65536 ? Number(answer) : next;
  }
}

const configured = () =>
  Boolean(settings().TOKEN_ENCRYPTION_KEY || process.env.TOKEN_ENCRYPTION_KEY);

/** Health of the installed server; the version must be the one of the command. */
async function serverState(installation) {
  if (installation.method === 'docker') {
    const output = await command(installation)
      .run(['health', '--json'])
      .catch((error) => error.message);
    const [, version] = /"version":"([^"]+)"/.exec(output) ?? [];
    return { healthy: output.includes('"healthy":true'), version };
  }
  const body = await healthAt(port({}));
  return { healthy: body?.status === 'ok', version: body?.version };
}

async function reportServer(installation, required) {
  const state = await serverState(installation);
  if (state.healthy) {
    ok(t('Server healthy (JamRelay {0})', state.version));
    const version = versionOf(installation.program);
    if (state.version !== version)
      note(
        t('The command is {0} but the server runs {1}. Run: jamrelay restart', version, state.version),
      );
  } else if (required)
    throw new Problem(
      'UNHEALTHY',
      t('JamRelay is installed, but the server is not healthy. Run: jamrelay doctor'),
    );
  else note(t('The server is not running. Start it with: jamrelay restart'));
}

// ---------------------------------------------------------------- Docker

function dockerPackages() {
  if (windows)
    return { commands: [['winget', 'install', '-e', '--id', 'Docker.DockerDesktop']] };
  if (process.platform === 'darwin')
    return { commands: which('brew') ? [['brew', 'install', '--cask', 'docker-desktop']] : [] };
  const system = parseEnv(text('/etc/os-release'));
  const sudo = root ? [] : ['sudo'];
  const start = [...sudo, 'systemctl', 'enable', '--now', 'docker'];
  if (system.ID === 'ubuntu')
    return {
      commands: [
        [...sudo, 'apt-get', 'update'],
        [...sudo, 'apt-get', 'install', '-y', 'docker.io', 'docker-compose-v2'],
        start,
      ],
    };
  if (system.ID === 'fedora')
    return {
      commands: [[...sudo, 'dnf', 'install', '-y', 'moby-engine', 'docker-compose'], start],
    };
  if (system.ID === 'arch' || system.ID_LIKE === 'arch')
    return {
      commands: [[...sudo, 'pacman', '-S', '--needed', 'docker', 'docker-compose'], start],
    };
  return { commands: [] };
}

/** Docker is only ever installed after an explicit answer; --yes is not one. */
async function requireDocker(docker, options) {
  if (docker.ready && docker.compose) return docker;
  if (docker.installed && !docker.ready)
    throw new Problem(
      'DOCKER_UNAVAILABLE',
      t('Docker is installed but does not answer. Start it, or run the installer with the rights to use it (sudo).'),
    );
  const { commands } = dockerPackages();
  note(t('Docker with the Compose plugin is required for this mode.'));
  console.log(`  https://docs.docker.com/engine/install/`);
  for (const line of commands) console.log(`  ${line.join(' ')}`);
  if (commands.length && interactive && !options['dry-run']) {
    const answer = await confirm(
      t('Run these commands now? They change the system and may ask for your password.'),
      {},
      false,
    );
    if (answer) {
      for (const [program, ...args] of commands)
        if ((await attach(program, args)) !== 0) break;
      const state = await dockerState();
      if (state.ready && state.compose) return state;
    }
  }
  throw new Problem(
    'NO_DOCKER',
    t('Install Docker, then run the installer again. Without Docker use --mode native.'),
  );
}

async function pullImage(manifest, options) {
  const image = `${CONFIG.image}@${manifest.image.digest}`;
  if (await attempt('docker', ['image', 'inspect', image])) return image;
  if (options.offline)
    throw new Problem(
      'NO_ARTIFACTS',
      t('The image {0} is not on this machine. Offline, use --mode native.', image),
    );
  step(t('Downloading the container image'));
  await run('docker', ['pull', image]);
  return image;
}

// ---------------------------------------------------------------- actions

function printPlan(rows) {
  console.log('');
  const width = Math.max(...rows.map(([name]) => name.length));
  for (const [name, value] of rows)
    console.log(
      `  ${paint(2, name.padEnd(width))}  ${String(value).replaceAll('\n', `\n${' '.repeat(width + 4)}`)}`,
    );
  console.log('');
}
const dryRun = () => {
  ok(t('Dry run: nothing was changed.'));
  return 0;
};

function nextSteps(installation) {
  console.log(`\n${paint(1, t('JamRelay installed successfully.'))}\n`);
  const bin = dirname(installation.launcher);
  if (!(process.env.PATH ?? '').split(delimiter).includes(bin) && !windows)
    console.log(`  ${t('In this terminal first run:')} export PATH="${bin}:$PATH"\n`);
  console.log(`  ${t('Run:')} jamrelay --help`);
  console.log(`  ${t('Spotify, assistants and public access:')} jamrelay onboard`);
  if (windows)
    console.log(`  ${t('Completion:')} . "${join(installation.directory, 'completion.ps1')}"`);
}

/** Settings, server and health after the program is in place. */
async function configure(installation, options, image, number) {
  const cli = command(installation);
  const docker = installation.method === 'docker';
  if (options['no-setup']) {
    note(t('Setup was skipped. Run: jamrelay setup'));
    return;
  }
  if (docker) {
    const fresh = !installation.registered;
    if (fresh) {
      mkdirSync(composeDirectory, { recursive: true, mode: 0o700 });
      const file = join(composeDirectory, '.env');
      // Compose reads the port from here on every start, not only today.
      if (number !== 5267 && !existsSync(file))
        writeFileSync(file, `JAMRELAY_PORT=${number}\n`, { mode: 0o600 });
      const code = await cli.attach(['setup', ...(interactive && !options.yes ? [] : ['--yes'])], {
        JAMRELAY_INSTALLER: '1',
        JAMRELAY_IMAGE: image,
        JAMRELAY_DIR: composeDirectory,
        JAMRELAY_PORT: String(number),
        ...(options['no-start'] ? { JAMRELAY_NO_START: '1' } : {}),
      });
      if (code !== 0) throw new Problem('SETUP', t('Setup did not finish. Run: jamrelay setup'));
    } else if (!options['no-start']) await cli.run(['start']);
  } else {
    if (!configured()) {
      const env = {
        JAMRELAY_INSTALLER: '1',
        ...(options.port || number !== 5267 ? { PORT: String(number) } : {}),
        ...(options['no-start'] ? { JAMRELAY_NO_START: '1' } : {}),
      };
      const ask = interactive && !options.yes;
      const code = await cli.attach(['setup', ...(ask ? [] : ['--yes'])], env);
      if (code !== 0) throw new Problem('SETUP', t('Setup did not finish. Run: jamrelay setup'));
      // The wizard has asked whether to start the server.
      if (ask) {
        ok(t('Configuration ready'));
        return reportServer(installation, false);
      }
    }
    if (!options['no-start'] && !(await serverState(installation)).healthy)
      await cli.run(['restart']);
  }
  ok(t('Configuration ready'));
  await reportServer(installation, !options['no-start']);
}

async function installFresh(options, docker) {
  let method = options.mode;
  if (!method) {
    // Docker restarts the server after a reboot, which suits servers; a desktop needs no daemon.
    const usable = process.platform === 'linux' && docker.ready && docker.compose;
    method = usable && !options.offline ? 'docker' : 'native';
  }
  const cliOnly = method === 'cli-only';
  if (cliOnly) {
    options['no-setup'] = true;
    method = 'native';
  }
  if (method === 'docker') await requireDocker(docker, options);
  const directory = resolve(options['install-dir'] ?? defaultDirectory);
  if (/[\r\n"%$`]/.test(directory) || directory === resolve('/') || directory === home)
    throw new Problem('USAGE', t('This installation directory cannot be used: {0}', directory), 2);
  const program = method === 'docker' ? join(directory, 'cli') : nativeProgram(directory);
  if (existsSync(directory)) {
    const foreign = readdirSync(directory).filter(
      (name) => !/^(runtime|cli|bin|lib|node_modules|completion\.\w+|jamrelay(\.\w+)?|\.staging-\d+|\w+\.old)$/.test(name),
    );
    if (foreign.length)
      throw new Problem(
        'PATH_CONFLICT',
        t('{0} contains other files ({1}). Choose an empty directory.', directory, foreign.slice(0, 3).join(', ')),
      );
  }
  requireWritable(directory);
  if (!windows) requireWritable(binFor(directory));
  checkLauncher(directory);
  const release = await findRelease(options);
  const { manifest } = release;
  ok(t('Release found: {0} ({1})', manifest.version, channelOf(manifest.version)));
  ok(t('Release signature verified (Ed25519)'));
  const number = options['no-setup'] || configured() ? port(options) : await choosePort(options);
  printPlan([
    [t('Version'), manifest.version],
    [t('Method'), cliOnly ? 'cli-only' : method],
    [t('Program'), directory],
    [t('Command'), join(binFor(directory), launcherName)],
    ...(cliOnly
      ? []
      : method === 'docker'
        ? [[t('Compose files'), composeDirectory]]
        : [
            [t('Settings'), places.config],
            [t('Data'), settings().JAMRELAY_DATA_DIR ?? places.data],
          ]),
    ...(options['no-setup'] ? [] : [[t('Address'), `http://127.0.0.1:${number}`]]),
    ...(windows || options['no-modify-path'] ? [] : [[t('Shell file'), shellFile()]]),
  ]);
  if (options['dry-run']) return dryRun();
  if (!(await confirm(t('Install JamRelay?'), options))) throw cancelled();

  recoverSwap(directory);
  const image =
    method === 'docker' && !options['no-setup'] ? await pullImage(manifest, options) : undefined;
  if (image) ok(t('Container image verified by digest'));
  await installProgram(method, directory, release, options);
  const installation = { method, managed: true, directory, program };
  await finishFiles(installation, options);
  ok(t('CLI installed'));
  await configure(installation, options, image, number);
  if (options.channel)
    await command(installation)
      .run(['update', 'channel', options.channel])
      .catch((error) => detail(error.message));
  nextSteps(installation);
  return 0;
}

/** Puts the program files, the command and the server back without touching data. */
async function repair(installation, options, docker) {
  if (installation.method === 'source')
    throw new Problem(
      'SOURCE',
      t('This is a source checkout in {0}. Repair it there: git status, npm ci, npm run build.', installation.program),
    );
  const isDocker = installation.method === 'docker';
  if (isDocker) await requireDocker(docker, options);
  const directory = installation.directory ?? resolve(options['install-dir'] ?? defaultDirectory);
  const npmOwned = installation.method === 'npm';
  const known = semver(installation.version ?? versionOf(installation.program ?? '-'));
  const version = known ? (installation.version ?? versionOf(installation.program)) : undefined;
  printPlan([
    [t('Method'), installation.method],
    [t('Program'), npmOwned ? installation.program : directory],
    [t('Version'), installation.container?.version ?? version ?? t('newest')],
  ]);
  if (options['dry-run']) return dryRun();
  if (!(await confirm(t('Repair JamRelay? Data and settings are kept.'), options)))
    throw cancelled();
  if (!npmOwned) {
    requireWritable(directory);
    recoverSwap(directory);
  }
  if (isDocker) {
    const copied =
      installation.container &&
      (await programFromContainer(directory, installation.container).catch((error) => {
        detail(error.message);
        return false;
      }));
    if (!copied) {
      const release = await findRelease({ ...options, version: options.version ?? version });
      ok(t('Release signature verified (Ed25519)'));
      await installProgram('docker', directory, release, options);
    }
    const next = { ...installation, managed: true, directory, program: join(directory, 'cli') };
    delete next.commandMethod;
    if (installation.commandMethod === 'native') remove(join(directory, programTop));
    await finishFiles(next, options);
    ok(t('CLI installed'));
    if (!options['no-start'] && (next.registered || next.container)) {
      // The image may have been removed; the signed release of the same version replaces it.
      const files = next.registered?.composeFiles ?? [];
      const usesCurrent = files.some((file) => /image: jamrelay:current/.test(text(file)));
      if (usesCurrent && !(await attempt('docker', ['image', 'inspect', 'jamrelay:current']))) {
        const release = await findRelease({ ...options, version: versionOf(next.program) });
        await run('docker', ['tag', await pullImage(release.manifest, options), 'jamrelay:current']);
      }
      await command(next).run(['start']);
      await reportServer(next, true);
    }
    return done(t('JamRelay was repaired.'));
  }
  const release = await findRelease({ ...options, version: options.version ?? version });
  ok(t('Release signature verified (Ed25519)'));
  const running = (await healthAt(port({})))?.status === 'ok';
  // Files in use cannot be replaced on Windows, and a server should not mix two copies.
  if (running && !installation.broken) await attemptStop(installation);
  if (npmOwned) {
    const path = await fetchPackage(release, workspace());
    ok(t('Package integrity verified (SHA-256)'));
    const prefix = resolve(installation.program, windows ? '../..' : '../../..');
    requireWritable(installation.program);
    await npm(['install', '-g', '--prefix', prefix, '--ignore-scripts', '--no-audit', '--no-fund', path]);
  } else {
    await installProgram('native', directory, release, options);
    installation = { ...installation, directory, program: nativeProgram(directory) };
    await finishFiles(installation, options);
  }
  ok(t('CLI installed'));
  if (!configured()) await configure(installation, options, undefined, port(options));
  else if (!options['no-start']) {
    if (!(await serverState(installation)).healthy) await command(installation).run(['restart']);
    await reportServer(installation, true);
  }
  return done(t('JamRelay was repaired.'));
}
const attemptStop = (installation) =>
  command(installation)
    .run(['stop'])
    .catch((error) => detail(error.message));
function done(message) {
  console.log(`\n${paint(1, message)}`);
  return 0;
}

async function useExisting(installation, options, docker) {
  const where = installation.program ?? installation.registered?.projectDirectory ?? '';
  ok(
    t(
      'Existing installation found: {0} ({1}) {2}',
      installation.container?.version ?? installation.version ?? '?',
      installation.method,
      where,
    ),
  );
  const wanted = options.mode === 'cli-only' ? undefined : options.mode;
  const kind = installation.method === 'docker' ? 'docker' : 'native';
  if (wanted && wanted !== kind)
    throw new Problem(
      'EXISTS',
      t('JamRelay is already installed ({0}). A second installation is not created; uninstall this one first to change the method.', kind),
    );
  if (options['install-dir'] && resolve(options['install-dir']) !== installation.directory)
    note(t('--install-dir is ignored: the existing installation stays where it is.'));
  if (installation.method === 'docker' && !docker.ready) await requireDocker(docker, options);
  if (installation.broken) {
    if (installation.method === 'docker')
      note(t('The jamrelay command is missing or damaged on this machine.'));
    else note(t('The installation is damaged: program files are missing.'));
    return repair(installation, options, docker);
  }
  const release = await findRelease(options);
  const { version } = release.manifest;
  ok(t('Release signature verified (Ed25519)'));
  const current =
    installation.method === 'docker'
      ? (installation.container?.version ?? installation.version)
      : installation.version;
  if (semver(current) && compare(version, current) > 0) {
    if (options.offline)
      throw new Problem('OFFLINE_UPDATE', t('Updates need a connection to GitHub. Nothing was changed.'));
    step(t('Update available: {0} -> {1}', current, version));
    // `jamrelay update` verifies, backs up, tests the migration and rolls back by itself.
    const code = await command(installation).attach([
      'update',
      ...(options.version ? ['--version', options.version] : []),
      ...(options.channel ? ['--channel', options.channel] : []),
      ...(options.yes ? ['--yes'] : []),
      ...(options['dry-run'] ? ['--dry-run'] : []),
    ]);
    if (code !== 0) throw new Problem('UPDATE', t('The update was not installed.'), code);
    if (options['dry-run']) return 0;
    if (versionOf(installation.program) !== version && installation.method !== 'docker') return 0; // declined
    if (installation.managed) {
      // Older images contain links that cannot be copied to Windows; the signed package is the same program.
      if (installation.method === 'docker' && versionOf(installation.program) !== version)
        if ((await serverState(installation)).version === version)
          await installProgram('docker', installation.directory, release, options);
      await finishFiles(installation, options);
    }
    await reportServer(installation, false);
    return 0;
  }
  ok(t('JamRelay {0} is up to date.', current));
  if (options['dry-run']) return dryRun();
  if (installation.managed)
    reportToShell({ bin: dirname(installation.launcher), action: 'add' });
  if (installation.managed && !existsSync(installation.launcher)) {
    await finishFiles(installation, options);
    ok(t('CLI installed'));
  }
  const isSet = installation.method === 'docker' ? installation.registered : configured();
  if (installation.method !== 'source' && !isSet && !options['no-setup'] && !installation.container) {
    note(t('JamRelay is not configured yet.'));
    const image =
      installation.method === 'docker' ? await pullImage(release.manifest, options) : undefined;
    await configure(installation, options, image, await choosePort(options));
    return 0;
  }
  await reportServer(installation, false);
  return 0;
}

// ---------------------------------------------------------------- uninstall

const remove = (path) => {
  if (!path || !existsSync(path)) return;
  detail(`remove ${path}`);
  rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};
const removeEmpty = (path) => {
  try {
    rmdirSync(path);
  } catch {
    // not empty or not there
  }
};

/** Files JamRelay writes into its data directory; anything else in there is not ours. */
const DATA_FILES =
  /^(jamrelay\.(db(-wal|-shm)?|pid|env(\.\w+)*)|jamrelay-server\.log|provider-credentials\.json.*|mcp-oauth(-clients)?\.json.*|cli-state\.json.*|\.jamrelay-.*|cli-cache|backups)$/;
function removeData(directory) {
  if (!existsSync(directory)) return;
  for (const name of readdirSync(directory).filter((item) => DATA_FILES.test(item)))
    remove(join(directory, name));
  removeEmpty(directory);
}

const composeArgs = (deployment, ...args) => [
  'compose',
  '--project-directory',
  deployment.projectDirectory,
  '-p',
  deployment.project,
  ...deployment.composeFiles.flatMap((file) => ['-f', file]),
  ...args,
];

async function uninstall(options, docker) {
  const installation = await detect(docker);
  if (!installation && !options.purge) {
    ok(t('No JamRelay installation was found.'));
    return 0;
  }
  if (installation?.method === 'source')
    throw new Problem(
      'SOURCE',
      t('This is a source checkout in {0}. Run npm unlink -g jamrelay and delete the directory yourself.', installation.program),
    );
  const deployment = installation?.registered;
  if (installation?.method === 'docker' && !docker.ready) await requireDocker(docker, options);
  const saved = settings();
  const data = resolve(saved.JAMRELAY_DATA_DIR || places.data);
  const volumes = [];
  if (options.purge && deployment) {
    // Also right after an uninstall that kept the data, when no container is left to ask.
    const config = JSON.parse(await run('docker', composeArgs(deployment, 'config', '--format', 'json')));
    for (const mount of config.services?.[deployment.service]?.volumes ?? [])
      if (mount.target === '/data' && mount.type === 'volume')
        volumes.push(config.volumes?.[mount.source]?.name ?? mount.source);
  } else if (options.purge && installation?.container) {
    const [info] = JSON.parse(await run('docker', ['inspect', installation.container.id]));
    for (const mount of info.Mounts ?? [])
      if (mount.Destination === '/data' && mount.Type === 'volume') volumes.push(mount.Name);
  }
  const kept = [
    installation?.method === 'docker' && deployment?.projectDirectory,
    existsSync(places.config) && places.config,
    existsSync(data) && data,
    existsSync(places.updates) && places.updates,
    ...volumes.map((name) => `docker volume ${name}`),
  ].filter(Boolean);
  printPlan([
    [t('Remove'), installation?.program ?? '-'],
    [options.purge ? t('Delete data') : t('Keep'), kept.join('\n') || '-'],
  ]);
  note(t('Node.js, Docker and other shared software are not removed.'));
  if (options['dry-run']) return dryRun();
  if (!(await confirm(t('Uninstall JamRelay?'), options, false))) throw cancelled();
  if (options.purge && !options['confirm-purge']) {
    // Losing accounts, history and backups needs its own answer.
    if (!interactive)
      throw new Problem(
        'CONFIRMATION_REQUIRED',
        t('Deleting all data without a terminal needs --confirm-purge in addition to --yes.'),
      );
    note(t('All accounts, settings, listening history and backups above will be deleted for good.'));
    if ((await ask(`${t('Type DELETE to confirm:')} `)) !== 'DELETE') throw cancelled();
  }

  if (installation?.method === 'docker') {
    if (deployment) {
      step(t('Stopping the server'));
      // Without -v: the volume with the data is never removed here.
      await run('docker', composeArgs(deployment, 'down', '-t', '30'));
    } else if (installation.container) {
      await run('docker', ['stop', '-t', '30', installation.container.id]);
      await run('docker', ['rm', installation.container.id]);
    }
    await attempt('docker', ['image', 'rm', 'jamrelay:current']);
  } else if (installation) {
    step(t('Stopping the server'));
    if (!installation.broken) await attemptStop(installation);
    if (await healthAt(port({})))
      throw new Problem(
        'SERVER_RUNNING',
        t('JamRelay is still running, started outside this command. Stop it, then run the uninstaller again.'),
      );
  }

  const receipt = readJson(receiptPath);
  if (installation?.method === 'npm' || installation?.commandMethod === 'npm') {
    const prefix = resolve(installation.program, windows ? '../..' : '../../..');
    await npm(['uninstall', '-g', '--prefix', prefix, 'jamrelay']);
  } else if (installation) {
    if (installation.managed) {
      for (const name of [programTop, `${programTop}.old`, 'cli', 'cli.old', 'completion.zsh', 'completion.ps1', 'jamrelay', 'jamrelay.cmd', 'jamrelay.ps1'])
        remove(join(installation.directory, name));
      // npm's own link next to lib/, left by an update.
      if (!windows) {
        remove(join(installation.directory, 'bin', 'jamrelay'));
        removeEmpty(join(installation.directory, 'bin'));
        // Windows cannot delete the Node.js that is running this; PowerShell does it afterwards.
        remove(join(installation.directory, 'runtime'));
        removeEmpty(installation.directory);
      }
    } else if (installation.program) remove(installation.program); // install-host-cli.sh
    if (installation.launcher) remove(installation.launcher);
    if (windows && installation.managed) removeEmpty(join(installation.directory, 'bin'));
    for (const file of receipt?.files ?? []) remove(file);
    if (!installation.managed && !windows)
      for (const file of ['/etc/bash_completion.d/jamrelay', join(home, '.local/share/bash-completion/completions/jamrelay')])
        try {
          remove(file);
        } catch {
          // belongs to root
        }
  }
  if (receipt?.shellFile) {
    const content = text(receipt.shellFile);
    if (BLOCK.test(content)) writeFileSync(receipt.shellFile, content.replace(BLOCK, ''));
  }
  remove(receiptPath);
  if (installation?.managed)
    reportToShell({ bin: dirname(installation.launcher), action: 'remove', directory: installation.directory });
  ok(t('JamRelay was removed.'));

  if (options.purge) {
    for (const name of volumes) await run('docker', ['volume', 'rm', name]);
    removeData(data);
    for (const key of ['JAMRELAY_DB_PATH', 'PROVIDER_CREDENTIAL_STORE_PATH', 'MCP_OAUTH_STORE_PATH', 'MCP_OAUTH_CLIENTS_PATH'])
      if (saved[key] && DATA_FILES.test(basename(saved[key]))) remove(saved[key]);
    if (deployment && resolve(deployment.projectDirectory) === resolve(composeDirectory)) {
      for (const name of ['compose.yml', '.env']) remove(join(composeDirectory, name));
      removeEmpty(composeDirectory);
    }
    remove(places.config);
    remove(join(dirname(places.config), 'cli-state.json'));
    for (const name of ['deployment.json', 'journal.json', 'history.jsonl', 'update.lock', 'backups'])
      remove(join(places.updates, name));
    remove(places.cache);
    // Last of all, after the lock file is gone.
    cleanups.unshift(() => [places.updates, stateDirectory, configBase].forEach(removeEmpty));
    ok(t('All JamRelay data was deleted.'));
  } else if (kept.length) {
    console.log(`\n${t('Kept, and used again when you reinstall:')}`);
    for (const path of kept) console.log(`  ${path}`);
  }
  return 0;
}

// ---------------------------------------------------------------- main

async function main() {
  const options = parse(rawArgs);
  const docker = await dockerState();
  ok(t('System supported: {0} {1}', { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform] ?? process.platform, process.arch));
  ok(t('Dependencies verified: Node.js {0}{1}', process.versions.node, docker.server ? `, Docker ${docker.server}` : ''));
  if (!options['dry-run']) lock();
  if (options.uninstall) return uninstall(options, docker);
  const installation = await detect(docker);
  // Another user's system-wide installation: one machine, one JamRelay.
  if (installation?.managed && !windows && !root && existsSync(installation.directory))
    try {
      accessSync(installation.directory, constants.W_OK);
    } catch {
      throw new Problem(
        'NO_PERMISSION',
        t('JamRelay is installed for the whole system in {0}. Run the installer with sudo.', installation.directory),
      );
    }
  if (!installation) {
    if (options.action !== 'install')
      throw new Problem('NOT_INSTALLED', t('No JamRelay installation was found.'));
    return installFresh(options, docker);
  }
  if (options.rollback) {
    if (installation.broken) throw new Problem('BROKEN', t('The installation is damaged: program files are missing.'));
    if (options['dry-run']) return command(installation).attach(['update', 'history']);
    const code = await command(installation).attach([
      'rollback',
      ...(options.yes ? ['--yes'] : []),
      ...(options['restore-data'] ? ['--restore-data'] : []),
    ]);
    if (code === 0 && installation.managed) await finishFiles(installation, options);
    return code;
  }
  if (options.repair) return repair(installation, options, docker);
  return useExisting(installation, options, docker);
}

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129],
])
  process.on(signal, () => {
    // A program that owns the terminal decides what Ctrl+C means.
    if (attached && signal === 'SIGINT') return;
    cleanup();
    process.exit(code);
  });

console.log(`${paint(1, 'JamRelay Installer')}\n`);
let exitCode = 1;
try {
  exitCode = await main();
} catch (error) {
  const denied = ['EACCES', 'EPERM', 'EROFS'].includes(error.code);
  if (error instanceof Problem) fail(error.message);
  else if (denied)
    fail(t('No permission to write to {0}. Choose another place with --install-dir.', error.path ?? ''));
  else fail(`${t('Unexpected problem:')} ${error.message}`);
  if (rawArgs.includes('--debug')) console.error(error.stack);
  else if (!(error instanceof Problem))
    console.error(`  ${t('Run again with --debug for details:')} ${CONFIG.issues}`);
  exitCode = error.exit ?? 1;
} finally {
  cleanup();
}
process.exitCode = exitCode;
