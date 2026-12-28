// A release server, a signing key and an isolated home directory for installer tests.
// Nothing here touches the real installation: every path, the PATH entries and the registry
// key are private to one test.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { buildInstallers, NODE } from '../../scripts/build-installers.js';

export const windows = process.platform === 'win32';
const signing = generateKeyPairSync('ed25519');
export const publicKey = signing.publicKey.export({ type: 'spki', format: 'pem' }) as string;
export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** JAMRELAY_TEST_SHELL=pwsh tests PowerShell 7 instead of Windows PowerShell 5.1. */
const shell =
  process.env.JAMRELAY_TEST_SHELL === 'pwsh'
    ? execFileSync('where', ['pwsh.exe']).toString().split(/\r?\n/)[0]!
    : join(process.env.SystemRoot ?? '', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

export const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createTcpServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

/** Serves the paths GitHub serves: releases/latest/download, releases/download/vX and the API. */
export class ReleaseServer {
  readonly files = new Map<string, Buffer>();
  readonly requests: string[] = [];
  private readonly versions: string[] = [];
  private server!: Server;
  url = '';

  async start() {
    this.server = createServer((request, response) => {
      const path = decodeURIComponent(request.url!.split('?')[0]!);
      this.requests.push(path);
      if (path === '/api')
        return void response.end(
          JSON.stringify(
            this.versions.map((version) => ({
              tag_name: `v${version}`,
              draft: false,
              prerelease: version.includes('-'),
              body: 'Notes',
              assets: [...this.files.entries()]
                .filter(([name]) => name.startsWith(`/releases/download/v${version}/`))
                .map(([name, data]) => ({
                  name: name.split('/').pop(),
                  browser_download_url: `${this.url}${name}`,
                  size: data.length,
                })),
            })),
          ),
        );
      const latest = this.versions.filter((version) => !version.includes('-')).at(-1);
      const file = this.files.get(
        path.replace('/releases/latest/download/', `/releases/download/v${latest}/`),
      );
      if (!file) return void response.writeHead(404).end();
      response.end(file);
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  publish(version: string, archive: Buffer, changes: Record<string, unknown> = {}) {
    const file = `jamrelay-${version}.tgz`;
    const manifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        version,
        channel: version.includes('-') ? 'beta' : 'stable',
        commit: 'a'.repeat(40),
        publishedAt: '2026-01-01T00:00:00Z',
        minimumVersion: '1.0.0',
        node: '>=22.13.0',
        databaseSchema: 1,
        image: { digest: `sha256:${'b'.repeat(64)}` },
        npm: { file, sha256: sha256(archive), size: archive.length, bundled: true },
        ...changes,
      }),
    );
    this.versions.push(version);
    this.put(version, file, archive);
    this.put(version, 'manifest.json', manifest);
    const signature = sign(null, manifest, signing.privateKey).toString('base64');
    this.put(version, 'manifest.json.sig', Buffer.from(`${signature}\n`));
  }

  put(version: string, name: string, data: Buffer) {
    this.files.set(`/releases/download/v${version}/${name}`, data);
  }
  get(version: string, name: string) {
    return this.files.get(`/releases/download/v${version}/${name}`)!;
  }
}

export type Result = { code: number; output: string };

/** One imaginary computer: its own home, settings, PATH and installer build. */
export class Machine {
  private constructor(
    readonly root: string,
    readonly port: number,
    readonly environmentKey: string,
    readonly env: NodeJS.ProcessEnv,
  ) {}

  static async create(
    release: { url: string },
    options: {
      node?: boolean;
      nodeArchive?: Record<string, string>;
      space?: boolean;
      image?: string;
    } = {},
  ) {
    // As root the installer writes to /usr/local: that is for the disposable systems of CI.
    if (process.getuid?.() === 0) throw new Error('Run the installer tests as a normal user.');
    const root = await mkdtemp(join(tmpdir(), options.space ? 'jam relay ' : 'jamrelay-machine-'));
    const home = join(root, 'home');
    mkdirSync(join(root, 'tmp'), { recursive: true });
    mkdirSync(home);
    const port = await freePort();
    const environmentKey = `Software\\JamRelayTest-${randomUUID()}`;
    await buildInstallers(join(root, 'scripts'), {
      version: '9.9.9',
      keys: [publicKey],
      releases: `${release.url}/releases`,
      api: `${release.url}/api`,
      node: {
        ...NODE,
        url: `${release.url}/node`,
        sha256: { ...NODE.sha256, ...options.nodeArchive },
      },
      environmentKey,
      ...(options.image ? { image: options.image } : {}),
      insecureLocalServer: true,
    });
    const system = windows
      ? [join(process.env.SystemRoot!, 'System32'), process.env.SystemRoot!]
      : ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
    let path = [dirname(process.execPath), ...system];
    if (options.node === false && !windows) {
      // Distributions keep node next to the tools the script needs: offer only the tools.
      const tools = join(root, 'tools');
      mkdirSync(tools);
      const names =
        'bash sh uname mktemp cat sed cut id mkdir rm mv cp tar gzip dirname basename curl sha256sum shasum getconf sw_vers sysctl ls chmod';
      for (const name of names.split(' '))
        try {
          const found = execFileSync('sh', ['-c', `command -v ${name}`])
            .toString()
            .trim();
          writeFileSync(join(tools, name), `#!/bin/sh\nexec ${found} "$@"\n`, { mode: 0o755 });
        } catch {
          // not on this system
        }
      path = [tools];
    } else if (options.node === false) path = system;
    else if (!windows) {
      // Auto mode prefers a working Docker on Linux; these tests are about the native installation.
      const stubs = join(root, 'stubs');
      mkdirSync(stubs);
      writeFileSync(join(stubs, 'docker'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      path = [stubs, ...path];
    }
    const env: NodeJS.ProcessEnv = {
      HOME: home,
      USERPROFILE: home,
      APPDATA: join(home, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(home, 'AppData', 'Local'),
      TMPDIR: join(root, 'tmp'),
      TEMP: join(root, 'tmp'),
      TMP: join(root, 'tmp'),
      PATH: path.join(delimiter),
      SHELL: '/bin/bash',
      LANG: 'en_US.UTF-8',
      JAMRELAY_LANGUAGE: 'en',
      PORT: String(port),
      npm_config_userconfig: join(home, '.npmrc'),
      npm_config_prefix: join(root, 'npm-global'),
      npm_config_cache: join(root, 'npm-cache'),
      npm_config_update_notifier: 'false',
    };
    if (windows)
      for (const name of [
        'SystemRoot',
        'SystemDrive',
        'ComSpec',
        'PATHEXT',
        'PROCESSOR_ARCHITECTURE',
        'ProgramFiles',
        'windir',
      ])
        env[name] = process.env[name];
    for (const directory of [env.APPDATA!, env.LOCALAPPDATA!])
      mkdirSync(directory, { recursive: true });
    return new Machine(root, port, environmentKey, env);
  }

  get home() {
    return join(this.root, 'home');
  }
  get installDir() {
    return windows
      ? join(this.env.LOCALAPPDATA!, 'Programs', 'JamRelay')
      : join(this.home, '.local', 'lib', 'jamrelay');
  }
  program(directory = this.installDir) {
    return windows
      ? join(directory, 'node_modules', 'jamrelay')
      : join(directory, 'lib', 'node_modules', 'jamrelay');
  }
  launcher(directory = this.installDir) {
    return windows
      ? join(directory, 'bin', 'jamrelay.cmd')
      : join(this.home, '.local', 'bin', 'jamrelay');
  }
  get stateDirectory() {
    return windows
      ? join(this.env.APPDATA!, 'JamRelay')
      : join(this.home, '.local', 'state', 'jamrelay');
  }
  get config() {
    return windows
      ? join(this.env.APPDATA!, 'JamRelay', 'jamrelay.env')
      : process.platform === 'darwin'
        ? join(this.home, 'Library', 'Application Support', 'JamRelay', 'jamrelay.env')
        : join(this.home, '.config', 'jamrelay', 'jamrelay.env');
  }
  get data() {
    return process.platform === 'linux'
      ? join(this.home, '.local', 'share', 'jamrelay')
      : join(dirname(this.config), 'data');
  }
  installedVersion(directory?: string) {
    const file = join(this.program(directory), 'package.json');
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).version : undefined;
  }

  /** Options are written as for install.sh; for PowerShell they become -Names. */
  run(args: string[], options: { script?: string; env?: NodeJS.ProcessEnv } = {}) {
    const script = join(
      this.root,
      'scripts',
      `${options.script ?? 'install'}.${windows ? 'ps1' : 'sh'}`,
    );
    const translate = (arg: string) =>
      arg.startsWith('--')
        ? `-${arg.slice(2).replace(/(^|-)([a-z])/g, (_, _dash, letter: string) => letter.toUpperCase())}`
        : arg;
    return windows
      ? this.spawn(
          shell,
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script].concat(
            args.map(translate),
          ),
          options.env,
        )
      : this.spawn('/bin/bash', [script, ...args], options.env);
  }

  /** The installed command, started the way a terminal starts it. */
  cli(...args: string[]) {
    return windows
      ? this.spawn(
          process.env.ComSpec!,
          ['/d', '/s', '/c', `""${this.launcher()}" ${args.join(' ')}"`],
          {},
          true,
        )
      : this.spawn(this.launcher(), args);
  }

  spawn(command: string, args: string[], env: NodeJS.ProcessEnv = {}, verbatim = false) {
    return new Promise<Result>((resolve, reject) => {
      const child = spawn(command, args, {
        cwd: this.home,
        env: { ...this.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsVerbatimArguments: verbatim,
      });
      let output = '';
      child.stdout.on('data', (chunk) => (output += chunk));
      child.stderr.on('data', (chunk) => (output += chunk));
      child.on('error', reject);
      // "exit", not "close": a server left running by a failed test may hold the pipes.
      child.on('exit', (code) => setTimeout(() => resolve({ code: code ?? -1, output }), 50));
    });
  }

  /** The user PATH entries the PowerShell installer wrote into the test registry key. */
  userPath() {
    try {
      return execFileSync('reg', ['query', `HKCU\\${this.environmentKey}`, '/v', 'Path'], {
        stdio: ['ignore', 'pipe', 'ignore'],
      }).toString();
    } catch {
      return '';
    }
  }

  async destroy() {
    try {
      process.kill(Number(readFileSync(join(this.data, 'jamrelay.pid'), 'utf8')), 'SIGKILL');
    } catch {
      // no server left
    }
    if (windows)
      try {
        execFileSync('reg', ['delete', `HKCU\\${this.environmentKey}`, '/f'], { stdio: 'ignore' });
      } catch {
        // never created
      }
    if (!this.root.startsWith(tmpdir()) || this.root.startsWith(homedir() + '/.'))
      throw new Error(`Refusing to delete ${this.root}`);
    await rm(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

/** A stand-in for JamRelay with the commands the installer uses. */
export function packProgram(root: string, version: string, broken = false) {
  const directory = join(root, `program-${version}`);
  mkdirSync(join(directory, 'dist'), { recursive: true });
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({
      name: 'jamrelay',
      version,
      type: 'module',
      bin: { jamrelay: 'dist/cli.js' },
      // Installing must never run code of a package.
      scripts: { postinstall: 'node -e "process.exit(1)"' },
    }),
  );
  writeFileSync(
    join(directory, 'dist', 'cli.js'),
    broken
      ? 'throw new Error("damaged");\n'
      : readFileSync(new URL('./installer-program.mjs', import.meta.url), 'utf8').replaceAll(
          '@VERSION@',
          version,
        ),
  );
  const npm = windows
    ? [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')]
    : undefined;
  const args = ['pack', directory, '--pack-destination', root, '--ignore-scripts', '--silent'];
  execFileSync(npm ? process.execPath : 'npm', [...(npm ?? []), ...args]);
  return readFileSync(join(root, `jamrelay-${version}.tgz`));
}
