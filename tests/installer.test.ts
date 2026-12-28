// The built install.sh / install.ps1 against a local release server and a stand-in program.
// scripts/e2e-installer.ts does the same with the real package.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildInstallers, INSTALLERS } from '../scripts/build-installers.js';
import { TRUSTED_RELEASE_KEYS } from '../src/update/keys.js';
import { Machine, packProgram, ReleaseServer, sha256, windows } from './fixtures/installer.js';

let packages: string;
let one: Buffer;
let two: Buffer;
let release: ReleaseServer;
const machines: Machine[] = [];
const machine = async (options?: Parameters<typeof Machine.create>[1]) => {
  const created = await Machine.create(release, options);
  machines.push(created);
  return created;
};
const calls = (on: Machine) => {
  const file = join(on.root, 'tmp', 'calls.txt');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};
/** Everything below a directory; Windows PowerShell keeps its own cache in the profile. */
const listing = (directory: string) =>
  existsSync(directory)
    ? (readdirSync(directory, { recursive: true }) as string[])
        .filter((path) => !/^AppData.Local.Microsoft/.test(path))
        .sort()
    : [];

beforeAll(async () => {
  packages = await mkdtemp(join(tmpdir(), 'jamrelay-packages-'));
  one = packProgram(packages, '1.0.0');
  two = packProgram(packages, '1.1.0');
}, 60_000);
afterAll(() => rm(packages, { recursive: true, force: true }));
beforeEach(async () => {
  release = await new ReleaseServer().start();
});
afterEach(async () => {
  for (const item of machines.splice(0)) await item.destroy();
  await release.stop();
});

describe('installation', { timeout: 120_000 }, () => {
  it('installs, starts, is idempotent, and uninstalls without touching data', async () => {
    release.publish('1.0.0', one);
    const m = await machine({ space: true });
    const first = await m.run(['--yes']);
    expect(first.output).toContain('Release signature verified');
    expect(first.output).toContain('Package integrity verified');
    expect(first.output).toContain('Server healthy (JamRelay 1.0.0)');
    expect(first.output).toContain('JamRelay installed successfully.');
    expect(first.code).toBe(0);
    expect((await m.cli('--version')).output.trim()).toBe('1.0.0');
    expect(existsSync(m.config)).toBe(true);
    if (windows) expect(m.userPath()).toContain(join(m.installDir, 'bin'));
    else
      expect(
        readFileSync(
          join(m.home, process.platform === 'darwin' ? '.bash_profile' : '.bashrc'),
          'utf8',
        ),
      ).toContain('.local/bin');

    // Again: nothing is downloaded besides the manifest, nothing changes.
    release.requests.length = 0;
    const before = [listing(m.installDir), readFileSync(m.launcher(), 'utf8')];
    const again = await m.run(['--yes']);
    expect(again.output).toContain('JamRelay 1.0.0 is up to date.');
    expect(again.code).toBe(0);
    expect(release.requests.some((path) => path.endsWith('.tgz'))).toBe(false);
    expect([listing(m.installDir), readFileSync(m.launcher(), 'utf8')]).toEqual(before);

    const removed = await m.run(['--yes'], { script: 'uninstall' });
    expect(removed.output).toContain('JamRelay was removed.');
    expect(removed.code).toBe(0);
    expect(existsSync(m.installDir)).toBe(false);
    expect(existsSync(m.launcher())).toBe(false);
    expect(readFileSync(join(m.data, 'jamrelay.db'), 'utf8')).toBe('listening history');
    expect(readFileSync(m.config, 'utf8')).toContain('secret-key');
    if (windows) expect(m.userPath()).not.toContain('JamRelay\\bin');
    else
      expect(
        readFileSync(
          join(m.home, process.platform === 'darwin' ? '.bash_profile' : '.bashrc'),
          'utf8',
        ),
      ).not.toContain('jamrelay');

    // A new installation picks the kept settings and data up again.
    const back = await m.run(['--yes']);
    expect(back.code).toBe(0);
    expect(calls(m).match(/^setup/gm)).toHaveLength(1);
    expect(readFileSync(m.config, 'utf8')).toContain('secret-key');
  });

  it('delegates updates and rollback to the installed command', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    await m.run(['--yes', '--no-start']);
    release.publish('1.1.0', two);
    const update = await m.run(['--update', '--yes', '--channel', 'stable']);
    expect(update.output).toContain('Update available: 1.0.0 -> 1.1.0');
    expect(calls(m)).toContain('update --channel stable --yes');
    const rollback = await m.run(['--rollback', '--yes', '--restore-data']);
    expect(rollback.code).toBe(0);
    expect(calls(m)).toContain('rollback --yes --restore-data');
    // The installer itself never replaces an installation with another version.
    expect(m.installedVersion()).toBe('1.0.0');
  });

  it('repairs missing program files with the same version and keeps settings', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    await m.run(['--yes']);
    await m.cli('stop');
    rmSync(join(m.program(), 'dist'), { recursive: true });
    release.publish('1.1.0', two);
    const settings = readFileSync(m.config, 'utf8');
    const found = await m.run(['--yes']);
    expect(found.output).toContain('The installation is damaged');
    expect(found.output).toContain('JamRelay was repaired.');
    expect(found.code).toBe(0);
    expect(m.installedVersion()).toBe('1.0.0');
    expect(readFileSync(m.config, 'utf8')).toBe(settings);
    const explicit = await m.run(['--repair', '--yes']);
    expect(explicit.output).toContain('Server healthy (JamRelay 1.0.0)');
    expect(explicit.code).toBe(0);
  });

  it('finishes what an interrupted installer left behind', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    await m.run(['--yes', '--no-start']);
    const top = join(m.installDir, windows ? 'node_modules' : 'lib');
    renameSync(top, `${top}.old`);
    mkdirSync(join(m.installDir, '.staging-1'));
    writeFileSync(join(m.stateDirectory, 'install.lock'), '999999999');
    const result = await m.run(['--yes', '--no-start']);
    expect(result.output).toContain('JamRelay was repaired.');
    expect(m.installedVersion()).toBe('1.0.0');
    expect(listing(m.installDir).some((name) => /staging|\.old$/.test(name))).toBe(false);
    expect(existsSync(join(m.stateDirectory, 'install.lock'))).toBe(false);
  });

  it('respects a custom directory and finds it again without being told', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const custom = join(m.root, 'my apps', 'jam');
    await m.run(['--yes', '--no-setup', '--install-dir', custom]);
    expect(m.installedVersion(custom)).toBe('1.0.0');
    const again = await m.run(['--yes', '--no-setup']);
    expect(again.output).toContain('up to date');
    expect(existsSync(m.installDir)).toBe(false);
  });

  it('adopts an npm installation instead of creating a second one', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const npm = windows
      ? [process.execPath, join(process.execPath, '..', 'node_modules/npm/bin/npm-cli.js')]
      : ['npm'];
    const archive = join(packages, 'jamrelay-1.0.0.tgz');
    await m.spawn(npm[0]!, [...npm.slice(1), 'install', '-g', '--ignore-scripts', archive]);
    const result = await m.run(['--yes', '--no-setup']);
    expect(result.output).toContain('Existing installation found: 1.0.0 (npm)');
    expect(existsSync(m.installDir)).toBe(false);
  });

  it('installs only the command with cli-only and nothing with dry-run', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const before = listing(m.home);
    const dry = await m.run(['--dry-run']);
    expect(dry.output).toContain('nothing was changed');
    expect(dry.code).toBe(0);
    expect(listing(m.home)).toEqual(before);
    expect((await m.run(['--yes', '--mode', 'cli-only'])).code).toBe(0);
    expect(m.installedVersion()).toBe('1.0.0');
    expect(calls(m)).not.toMatch(/^setup/m);
    expect(existsSync(m.config)).toBe(false);
  });

  it('installs from local signed files without a network', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const files = join(m.root, 'usb stick');
    mkdirSync(files);
    for (const name of ['manifest.json', 'manifest.json.sig', 'jamrelay-1.0.0.tgz'])
      writeFileSync(join(files, name), release.get('1.0.0', name));
    release.requests.length = 0;
    const result = await m.run(['--yes', '--no-setup', '--offline', files]);
    expect(result.code).toBe(0);
    expect(m.installedVersion()).toBe('1.0.0');
    expect(release.requests).toEqual([]);
  });

  it('finds beta releases only when asked', async () => {
    const beta = packProgram(packages, '1.2.0-beta.1');
    release.publish('1.0.0', one);
    release.publish('1.2.0-beta.1', beta);
    const m = await machine();
    expect((await m.run(['--dry-run'])).output).toContain('Release found: 1.0.0 (stable)');
    const result = await m.run(['--dry-run', '--channel', 'beta']);
    expect(result.output).toContain('Release found: 1.2.0-beta.1 (beta)');
  });

  it('deletes data only with its own confirmation, and then only files of JamRelay', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    await m.run(['--yes', '--no-start']);
    writeFileSync(join(m.data, 'holiday.jpg'), 'mine');
    const refused = await m.run(['--purge', '--yes'], { script: 'uninstall' });
    expect(refused.output).toContain('--confirm-purge');
    expect(refused.code).toBe(1);
    expect(m.installedVersion()).toBe('1.0.0');
    const purge = ['--purge', '--yes', '--confirm-purge'];
    expect((await m.run(purge, { script: 'uninstall' })).code).toBe(0);
    expect(existsSync(m.config)).toBe(false);
    expect(readdirSync(m.data)).toEqual(['holiday.jpg']);
  });
});

describe('refusals', { timeout: 120_000 }, () => {
  const untouched = (m: Machine) => {
    expect(existsSync(m.program())).toBe(false);
    expect(existsSync(m.launcher())).toBe(false);
    expect(existsSync(m.config)).toBe(false);
  };

  it('rejects a bad signature, an unsigned release and a replayed manifest', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const manifest = release.get('1.0.0', 'manifest.json');
    const forged = Buffer.from(manifest.toString().replace('"1.0.0"', '"1.0.1"'));
    release.put('1.0.0', 'manifest.json', forged);
    const bad = await m.run(['--yes']);
    expect(bad.output).toContain('The release signature is not valid');
    expect(bad.code).toBe(1);
    release.files.delete('/releases/download/v1.0.0/manifest.json.sig');
    expect((await m.run(['--yes'])).output).toContain('is not signed');
    // A genuine old manifest offered as a newer version.
    release.publish('1.1.0', two);
    release.publish('1.0.0', one);
    for (const name of ['manifest.json', 'manifest.json.sig'])
      release.put('1.1.0', name, release.get('1.0.0', name));
    expect((await m.run(['--yes', '--version', '1.1.0'])).code).toBe(1);
    untouched(m);
  });

  it('rejects changed, truncated and oversized packages', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const changed = Buffer.from(one);
    changed[changed.length - 1]! ^= 1;
    for (const data of [changed, one.subarray(0, 100), Buffer.concat([one, one])]) {
      release.put('1.0.0', 'jamrelay-1.0.0.tgz', data);
      const result = await m.run(['--yes']);
      expect(result.output).toContain('does not match the signed manifest');
      expect(result.code).toBe(1);
    }
    untouched(m);
  });

  it('does not install a program that cannot start', async () => {
    mkdirSync(join(packages, 'broken'), { recursive: true });
    release.publish('1.0.0', packProgram(join(packages, 'broken'), '1.0.0', true));
    const m = await machine();
    expect((await m.run(['--yes'])).code).toBe(1);
    untouched(m);
  });

  it('explains a missing network', async () => {
    const m = await machine();
    const offline = await Machine.create({ url: 'http://127.0.0.1:9' });
    machines.push(offline);
    const result = await offline.run(['--yes']);
    expect(result.output).toContain('GitHub could not be reached');
    expect(result.code).toBe(1);
    untouched(offline);
    untouched(m);
  });

  it('asks before installing and never guesses without a terminal', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const result = await m.run([]);
    expect(result.output).toContain('--yes');
    expect(result.code).toBe(1);
    untouched(m);
  });

  it('reports a port conflict with a usable alternative', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const listen = (answer: string) =>
      new Promise<Server>((resolve) => {
        const server = createServer((_, response) => response.end(answer));
        server.listen(m.port, '127.0.0.1', () => resolve(server));
      });
    const other = await listen('hello');
    const conflict = await m.run(['--yes']);
    expect(conflict.output).toMatch(/Port \d+ is used by another program.*--port \d+/);
    other.close();
    const jamrelay = await listen('{"status":"ok","version":"1.0.0"}');
    expect((await m.run(['--yes'])).output).toContain('no second installation was created');
    jamrelay.close();
    untouched(m);
  });

  it('lets only one installer work at a time', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const results = await Promise.all([m.run(['--yes']), m.run(['--yes'])]);
    const winner = results.filter((result) => result.output.includes('installed successfully'));
    expect(winner).toHaveLength(1);
    const loser = results.find((result) => result !== winner[0])!;
    expect(loser.output).toMatch(/already running|up to date/);
    expect(m.installedVersion()).toBe('1.0.0');
  });

  it('leaves foreign files and commands alone', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    mkdirSync(m.installDir, { recursive: true });
    writeFileSync(join(m.installDir, 'thesis.txt'), 'mine');
    const result = await m.run(['--yes']);
    expect(result.output).toContain('contains other files (thesis.txt)');
    expect(readFileSync(join(m.installDir, 'thesis.txt'), 'utf8')).toBe('mine');
    untouched(m);
  });

  it.skipIf(windows || process.getuid?.() === 0)('needs write permission', async () => {
    release.publish('1.0.0', one);
    const m = await machine();
    const locked = join(m.root, 'locked');
    mkdirSync(locked, { mode: 0o500 });
    const result = await m.run(['--yes', '--install-dir', join(locked, 'jam')]);
    chmodSync(locked, 0o700);
    expect(result.output).toContain('No permission to write');
    expect(result.code).toBe(1);
    untouched(m);
  });

  it('rejects unknown options and values', async () => {
    const m = await machine();
    for (const args of [['--nonsense'], ['--mode', 'magic']])
      expect((await m.run(args)).code).not.toBe(0);
  });
});

describe('Node.js', { timeout: 120_000 }, () => {
  const platform = `${{ win32: 'win', darwin: 'darwin' }[process.platform as string] ?? 'linux'}-${process.arch}`;
  const name = `node-v24.24.0-${platform}`;
  const file = `${name}.${windows ? 'zip' : 'tar.gz'}`;

  it('is offered, never installed silently, and rejected when damaged', async () => {
    release.publish('1.0.0', one);
    const m = await machine({ node: false });
    const refused = await m.run([]);
    expect(refused.output).toContain('needs Node.js 22.13');
    expect(refused.code).toBe(1);
    release.files.set(`/node/v24.24.0/${file}`, Buffer.from('not node'));
    const damaged = await m.run(['--yes']);
    expect(damaged.output).toContain('SHA-256 mismatch');
    expect(damaged.code).toBe(1);
    expect(listing(m.installDir).filter((item) => item !== 'runtime')).toEqual([]);
  });

  it.skipIf(windows)('is used privately when the system has none', async () => {
    release.publish('1.0.0', one);
    const bin = join(packages, name, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, {
      mode: 0o755,
    });
    execFileSync('tar', ['-czf', join(packages, file), '-C', packages, name]);
    const archive = readFileSync(join(packages, file));
    release.files.set(`/node/v24.24.0/${file}`, archive);
    const m = await machine({ node: false, nodeArchive: { [platform]: sha256(archive) } });
    const result = await m.run(['--yes', '--no-setup']);
    expect(result.output).toContain('JamRelay installed successfully.');
    expect(readFileSync(m.launcher(), 'utf8')).toContain(`runtime/${name}/bin/node`);
    expect((await m.cli('--version')).output.trim()).toBe('1.0.0');
    expect((await m.run(['--yes'], { script: 'uninstall' })).code).toBe(0);
    expect(existsSync(m.installDir)).toBe(false);
  });
});

describe('published scripts', () => {
  it('trust only the release key and cannot be redirected', async () => {
    const directory = join(packages, 'published');
    await buildInstallers(directory);
    cpSync(directory, join(packages, 'copy'), { recursive: true });
    await buildInstallers(directory);
    const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
    for (const name of INSTALLERS) {
      const text = readFileSync(join(directory, name), 'utf8');
      // The signing machine rebuilds the scripts and compares them with the draft.
      expect(text).toBe(readFileSync(join(packages, 'copy', name), 'utf8'));
      expect(text).toMatch(/^[\x00-\x7f]*$/);
      expect(text).not.toMatch(/@@[A-Z_]+@@|PRIVATE KEY|http:\/\/(?!127\.0\.0\.1)/);
      expect(text).toContain(version);
      for (const key of TRUSTED_RELEASE_KEYS) expect(text).toContain(key.split('\n')[1]);
    }
  });

  it('are translated completely', () => {
    const source = readFileSync('install/src/bootstrap.mjs', 'utf8');
    const used = new Set(
      [...source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)].map((match) => match[1]!),
    );
    const messages = JSON.parse(readFileSync('install/src/messages.json', 'utf8'));
    expect(Object.keys(messages).sort()).toEqual([...used].sort());
    for (const [message, translations] of Object.entries<string[]>(messages)) {
      expect(translations).toHaveLength(4);
      const holes = (text: string) => (text.match(/\{\d\}/g) ?? []).sort();
      for (const text of translations) expect(holes(text)).toEqual(holes(message));
    }
  });
});
