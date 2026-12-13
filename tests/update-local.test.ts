// End to end with real git and npm against a tiny stand-in program.
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rollback, update } from '../src/update/engine.js';
import { run } from '../src/update/exec.js';
import { LocalTarget } from '../src/update/local-target.js';
import { UpdateStore, type Deployment } from '../src/update/store.js';

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' }) as string;

let root: string;
const previousPrefix = process.env.npm_config_prefix;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'jamrelay-local-update-'));
});
afterEach(async () => {
  if (previousPrefix === undefined) delete process.env.npm_config_prefix;
  else process.env.npm_config_prefix = previousPrefix;
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .toString()
    .trim();

/** A program that reports its version and appends to the data directory when migrating. */
function writeProgram(directory: string, version: string, brokenMigration = false) {
  mkdirSync(join(directory, 'dist'), { recursive: true });
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({
      name: 'jamrelay',
      version,
      type: 'module',
      scripts: { build: 'node -e "0"' },
      bin: { jamrelay: 'dist/cli.js' },
    }),
  );
  writeFileSync(
    join(directory, 'package-lock.json'),
    JSON.stringify({
      name: 'jamrelay',
      version,
      lockfileVersion: 3,
      requires: true,
      packages: { '': { name: 'jamrelay', version } },
    }),
  );
  writeFileSync(
    join(directory, 'dist', 'cli.js'),
    `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
if (process.argv[2] === '--version') console.log('${version}');
if (process.argv[2] === 'migrate') {
  if (${brokenMigration}) process.exit(1);
  writeFileSync(join(process.env.JAMRELAY_DATA_DIR, 'migrated-by-${version}'), '');
}
`,
  );
}

function releases(
  versions: Array<{ version: string; commit: string; tarball?: Buffer }>,
): typeof fetch {
  const files = new Map<string, Buffer | string>();
  const list = versions.map(({ version, commit, tarball = Buffer.from('unused') }) => {
    const base = `https://github.com/makkiattooo/JamRelay/releases/download/v${version}`;
    const manifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        version,
        channel: 'stable',
        commit,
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
    files.set(`${base}/manifest.json`, manifest);
    files.set(
      `${base}/manifest.json.sig`,
      sign(null, manifest, keys.privateKey).toString('base64'),
    );
    files.set(`${base}/jamrelay.tgz`, tarball);
    return {
      tag_name: `v${version}`,
      draft: false,
      prerelease: false,
      body: '',
      assets: ['manifest.json', 'manifest.json.sig', 'jamrelay.tgz'].map((name) => ({
        name,
        browser_download_url: `${base}/${name}`,
        size: 1,
      })),
    };
  });
  return (async (input: string) =>
    input.startsWith('https://api.github.com/')
      ? new Response(JSON.stringify(list))
      : new Response(files.get(input))) as unknown as typeof fetch;
}

function host() {
  const data = join(root, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, 'account'), 'connected');
  writeFileSync(join(root, 'jamrelay.env'), 'TOKEN_ENCRYPTION_KEY="kept"\n');
  return { data, config: join(root, 'jamrelay.env') };
}

const engine = (deployment: Deployment, request: typeof fetch) => {
  const store = new UpdateStore(join(root, 'updates'));
  const target = new LocalTarget(deployment as never, run, request);
  return {
    store,
    target,
    request,
    keys: [publicKey],
    log: () => undefined,
    confirm: async () => true,
  };
};
const stable = { channel: 'stable' as const };

describe('source installation', () => {
  it('updates to the signed tag, rolls back, and keeps data and configuration', async () => {
    const { data, config } = host();
    const origin = join(root, 'origin');
    const checkout = join(root, 'checkout');
    mkdirSync(origin);
    git(origin, 'init', '-q');
    const commits: Record<string, string> = {};
    for (const [version, broken] of [
      ['1.0.0', false],
      ['2.0.0', false],
      ['3.0.0', true],
    ] as const) {
      writeProgram(origin, version, broken);
      git(origin, 'add', '-A');
      git(origin, 'commit', '-q', '-m', version);
      git(origin, 'tag', `v${version}`);
      commits[version] = git(origin, 'rev-parse', 'HEAD');
    }
    git(root, 'clone', '-q', origin, checkout);
    git(checkout, 'checkout', '-q', '--detach', 'v1.0.0');
    const deployment = {
      type: 'source' as const,
      packageRoot: checkout,
      configPath: config,
      dataDirectory: data,
    };
    const version = () =>
      JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8')).version as string;

    const toTwo = engine(deployment, releases([{ version: '2.0.0', commit: commits['2.0.0']! }]));
    await update(toTwo, stable);
    expect(version()).toBe('2.0.0');

    // A release whose migration fails on the scratch copy never replaces the program.
    const toThree = engine(deployment, releases([{ version: '3.0.0', commit: commits['3.0.0']! }]));
    await expect(update(toThree, stable)).rejects.toMatchObject({ code: 'ROLLED_BACK' });
    expect(version()).toBe('2.0.0');
    expect(existsSync(join(data, 'migrated-by-3.0.0'))).toBe(false);

    await rollback({ ...toTwo, confirm: async () => true });
    expect(version()).toBe('1.0.0');
    expect(readFileSync(join(data, 'account'), 'utf8')).toBe('connected');
    expect(readFileSync(config, 'utf8')).toContain('kept');

    // A tag that was moved after signing is rejected.
    const forged = engine(deployment, releases([{ version: '2.0.0', commit: 'f'.repeat(40) }]));
    await expect(update(forged, stable)).rejects.toThrow('signed commit');
    expect(version()).toBe('1.0.0');
  }, 180_000);
});

describe('npm installation', () => {
  it('installs the verified package globally and can return to the previous one', async () => {
    const { data, config } = host();
    const prefix = join(root, 'prefix');
    mkdirSync(prefix);
    process.env.npm_config_prefix = prefix;
    const pack = async (version: string) => {
      const directory = join(root, `source-${version}`);
      writeProgram(directory, version);
      const name = (await run('npm', ['pack', directory, '--pack-destination', root]))
        .trim()
        .split('\n')
        .pop()!;
      return join(root, name);
    };
    await run('npm', ['install', '-g', await pack('1.0.0')]);
    const installed = [join(prefix, 'node_modules'), join(prefix, 'lib', 'node_modules')]
      .map((modules) => join(modules, 'jamrelay'))
      .find((path) => existsSync(path))!;
    const version = () =>
      JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).version as string;
    const deployment = {
      type: 'npm' as const,
      packageRoot: installed,
      configPath: config,
      dataDirectory: data,
    };

    const dependencies = engine(
      deployment,
      releases([
        { version: '2.0.0', commit: 'a'.repeat(40), tarball: readFileSync(await pack('2.0.0')) },
      ]),
    );
    await update(dependencies, stable);
    expect(version()).toBe('2.0.0');
    await rollback({ ...dependencies, confirm: async () => true });
    expect(version()).toBe('1.0.0');
    expect(readFileSync(join(data, 'account'), 'utf8')).toBe('connected');
  }, 180_000);
});
