// What the one-command installers rely on in the program itself.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completion } from '../src/cli/help.js';
import { composeFile } from '../src/host/install.js';
import { useDataDirectory } from '../src/runtime/setup.js';
import { update } from '../src/update/engine.js';
import { run } from '../src/update/exec.js';
import { LocalTarget } from '../src/update/local-target.js';
import { UpdateStore } from '../src/update/store.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'jamrelay-support-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

/** A packed program that answers --version and migrate, and records a restart. */
async function pack(version: string) {
  const directory = join(root, `source-${version}`);
  mkdirSync(join(directory, 'dist'), { recursive: true });
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'jamrelay', version, type: 'module', bin: 'dist/cli.js' }),
  );
  writeFileSync(
    join(directory, 'dist', 'cli.js'),
    `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
if (process.argv[2] === '--version') console.log('${version}');
if (process.argv[2] === 'restart') writeFileSync(process.env.JAMRELAY_CONFIG_PATH + '.restarted', '${version}');
`,
  );
  const output = await run('npm', ['pack', directory, '--pack-destination', root]);
  return join(root, output.trim().split('\n').pop()!);
}

describe('update of an installation without registered commands', () => {
  it('stops and restarts the background server and keeps to its own directory', async () => {
    const data = join(root, 'data');
    const configPath = join(root, 'jamrelay.env');
    const prefix = join(root, 'program');
    const other = join(root, 'npm-default');
    for (const directory of [data, prefix, other]) mkdirSync(directory);
    writeFileSync(configPath, 'TOKEN_ENCRYPTION_KEY="kept"\n');
    await run('npm', ['install', '-g', '--prefix', prefix, await pack('1.0.0')]);
    const packageRoot = [
      join(prefix, 'node_modules', 'jamrelay'),
      join(prefix, 'lib', 'node_modules', 'jamrelay'),
    ].find((path) => existsSync(path))!;
    // npm of this shell points somewhere else; the update must not follow it.
    vi.stubEnv('npm_config_prefix', other);

    const tarball = readFileSync(await pack('2.0.0'));
    const keys = generateKeyPairSync('ed25519');
    const manifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        version: '2.0.0',
        channel: 'stable',
        commit: 'a'.repeat(40),
        publishedAt: '2026-01-01T00:00:00Z',
        minimumVersion: '1.0.0',
        node: '>=22.13.0',
        databaseSchema: 1,
        image: { digest: `sha256:${'b'.repeat(64)}` },
        npm: {
          file: 'jamrelay.tgz',
          sha256: createHash('sha256').update(tarball).digest('hex'),
          size: tarball.length,
        },
      }),
    );
    const base = 'https://github.com/makkiattooo/JamRelay/releases/download/v2.0.0';
    const files: Record<string, Buffer | string> = {
      'manifest.json': manifest,
      'manifest.json.sig': sign(null, manifest, keys.privateKey).toString('base64'),
      'jamrelay.tgz': tarball,
    };
    const request = (async (url: string) =>
      url.startsWith('https://api.github.com/')
        ? new Response(
            JSON.stringify([
              {
                tag_name: 'v2.0.0',
                draft: false,
                prerelease: false,
                body: '',
                assets: Object.keys(files).map((name) => ({
                  name,
                  browser_download_url: `${base}/${name}`,
                  size: 1,
                })),
              },
            ]),
          )
        : new Response(files[url.split('/').pop()!])) as unknown as typeof fetch;

    // A process that holds the installation the way the server does.
    const source = pathToFileURL(resolve('src/runtime/installation.ts')).href;
    const server = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '-e',
        `const { lockInstallation } = await import(${JSON.stringify(source)});
         const unlock = await lockInstallation(${JSON.stringify(configPath)});
         process.on('SIGTERM', () => { unlock(); process.exit(0); });
         console.log('ready'); setInterval(() => {}, 1000);`,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    try {
      await new Promise((ready) => server.stdout.once('data', ready));
      writeFileSync(join(data, 'jamrelay.pid'), String(server.pid));
      const deployment = { type: 'npm' as const, packageRoot, configPath, dataDirectory: data };
      await update(
        {
          store: new UpdateStore(join(root, 'updates')),
          target: new LocalTarget(deployment as never, run, request),
          request,
          keys: [keys.publicKey.export({ type: 'spki', format: 'pem' }) as string],
          log: () => undefined,
          confirm: async () => true,
        } as never,
        { channel: 'stable' },
      );
      expect(server.exitCode ?? server.signalCode).not.toBeNull();
    } finally {
      server.kill('SIGKILL');
    }
    expect(JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')).version).toBe(
      '2.0.0',
    );
    expect(existsSync(join(other, 'node_modules'))).toBe(false);
    expect(existsSync(join(other, 'lib'))).toBe(false);
    expect(readFileSync(`${configPath}.restarted`, 'utf8')).toBe('2.0.0');
  }, 180_000);

  it('does not stop a foreign process that reused the recorded number', async () => {
    const configPath = join(root, 'jamrelay.env');
    writeFileSync(configPath, '');
    const foreign = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    try {
      writeFileSync(join(root, 'jamrelay.pid'), String(foreign.pid));
      const target = new LocalTarget(
        { type: 'npm', packageRoot: root, configPath, dataDirectory: root } as never,
        run,
      );
      await target.stop();
      expect(foreign.exitCode ?? foreign.signalCode).toBeNull();
    } finally {
      foreign.kill('SIGKILL');
    }
  }, 60_000);
});

describe('data folder of a new installation', () => {
  it('moves every file setting together and refuses unusable folders', () => {
    const settings: Record<string, string> = { JAMRELAY_DATA_DIR: join(root, 'default') };
    const chosen = join(root, 'music data');
    expect(useDataDirectory(settings, chosen)).toBe(true);
    expect(settings).toEqual({
      JAMRELAY_DATA_DIR: chosen,
      JAMRELAY_DB_PATH: join(chosen, 'jamrelay.db'),
      PROVIDER_CREDENTIAL_STORE_PATH: join(chosen, 'provider-credentials.json'),
      MCP_OAUTH_STORE_PATH: join(chosen, 'mcp-oauth.json'),
      MCP_OAUTH_CLIENTS_PATH: join(chosen, 'mcp-oauth-clients.json'),
    });
    const before = { ...settings };
    // Data of another installation is never taken over.
    const used = join(root, 'used');
    mkdirSync(used);
    writeFileSync(join(used, 'jamrelay.db'), '');
    writeFileSync(join(root, 'file'), '');
    for (const folder of ['relative', `${root}"x`, used, join(root, 'file')])
      expect(useDataDirectory(settings, folder), folder).toBe(false);
    expect(settings).toEqual(before);
  });
});

// npm 10 runs "prepare" when it packs an installed directory, even with --ignore-scripts.
it('can pack an installed program, which has no development tools', async () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'x', version: '1.0.0', scripts: { prepare: scripts.prepare } }),
  );
  await run('npm', ['run', 'prepare', '--prefix', root]);
}, 60_000);

it('tells the container which port the host publishes', () => {
  const text = composeFile('image');
  expect(text).toContain("JAMRELAY_HOST_PORT: '${JAMRELAY_PORT:-5267}'");
  expect(text).toContain("'127.0.0.1:${JAMRELAY_PORT:-5267}:5267'");
});

describe('completion', () => {
  it('loads compinit for zsh only when needed', () => {
    expect(completion('zsh')).toContain('(( $+functions[compdef] )) || compinit');
    expect(completion('powershell')).toContain('Register-ArgumentCompleter');
    expect(completion('tcsh')).toBeUndefined();
  });

  it.runIf(process.platform === 'win32')(
    'completes commands and flags in PowerShell',
    () => {
      const script = join(root, 'completion.ps1');
      writeFileSync(
        script,
        `${completion('powershell')}
foreach ($line in 'jamrelay upda', 'jamrelay update ', 'jamrelay update --ch') {
  (TabExpansion2 $line $line.Length).CompletionMatches.CompletionText -join ','
}`,
      );
      const shell = join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe');
      const [command, second, flag] = execFileSync(
        shell,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
        { encoding: 'utf8' },
      ).split(/\r?\n/);
      expect(command).toBe('update');
      expect(second!.split(',')).toContain('history');
      expect(flag!.split(',')).toEqual(expect.arrayContaining(['--check', '--channel']));
    },
    60_000,
  );
});
