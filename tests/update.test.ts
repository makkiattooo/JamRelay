import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { check, rollback, update } from '../src/update/engine.js';
import { UpdateError } from '../src/update/errors.js';
import { DockerTarget, detectDocker } from '../src/update/docker-target.js';
import { downloadPackage, listReleases, loadManifest } from '../src/update/releases.js';
import { UpdateStore } from '../src/update/store.js';
import type { UpdateTarget } from '../src/update/target.js';

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' }) as string;
const DOWNLOAD = 'https://github.com/makkiattooo/JamRelay/releases/download';
const tarball = Buffer.from('a release package');

function github(versions: string[], tamper: { manifest?: boolean; package?: boolean } = {}) {
  const files = new Map<string, Buffer | string>();
  const releases = versions.map((version) => {
    const manifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        version,
        channel: version.includes('-') ? 'beta' : 'stable',
        commit: 'a'.repeat(40),
        publishedAt: '2026-01-01T00:00:00Z',
        minimumVersion: '1.0.0',
        node: '>=22.13.0',
        databaseSchema: 99,
        image: { digest: `sha256:${'b'.repeat(64)}` },
        npm: {
          file: 'jamrelay.tgz',
          sha256: createHash('sha256').update(tarball).digest('hex'),
          size: tarball.length,
        },
      }),
    );
    const base = `${DOWNLOAD}/v${version}`;
    files.set(`${base}/manifest.json`, tamper.manifest ? Buffer.from(manifest + ' ') : manifest);
    files.set(
      `${base}/manifest.json.sig`,
      sign(null, manifest, keys.privateKey).toString('base64'),
    );
    files.set(`${base}/jamrelay.tgz`, tamper.package ? Buffer.from('b release package') : tarball);
    return {
      tag_name: `v${version}`,
      draft: false,
      prerelease: version.includes('-'),
      body: `Notes for ${version}`,
      assets: ['manifest.json', 'manifest.json.sig', 'jamrelay.tgz'].map((name) => ({
        name,
        browser_download_url: `${base}/${name}`,
        size: 1,
      })),
    };
  });
  return (async (input: string) => {
    if (input.startsWith('https://api.github.com/')) return new Response(JSON.stringify(releases));
    const file = files.get(input);
    return file === undefined ? new Response('', { status: 404 }) : new Response(file);
  }) as unknown as typeof fetch;
}

type Step = 'prepare' | 'stop' | 'backup' | 'validate' | 'apply' | 'start' | 'verify';
/** An installation in memory: the running version, its data and injectable failures. */
function fakeTarget(options: { fail?: Step; dataBreaksOldRelease?: boolean } = {}) {
  const state = { version: '1.0.0', data: 'original', running: true, events: [] as string[] };
  let pending = '';
  const step = async (name: Step) => {
    state.events.push(name);
    if (options.fail === name) {
      options.fail = undefined;
      throw new UpdateError('INJECTED', `${name} failed.`);
    }
  };
  const target: UpdateTarget = {
    type: 'docker',
    currentVersion: async () => state.version,
    requiredSpace: async () => 1,
    prepare: () => step('prepare'),
    stop: async () => {
      await step('stop');
      state.running = false;
    },
    backup: async () => {
      await step('backup');
      pending = state.data;
      return state.version;
    },
    validateMigration: () => step('validate'),
    apply: async (manifest) => {
      await step('apply');
      state.version = manifest.version;
    },
    start: async () => {
      await step('start');
      state.running = true;
      if (state.version === '2.0.0') state.data = 'migrated';
    },
    verify: async (version) => {
      await step('verify');
      const broken = options.dataBreaksOldRelease && state.data === 'migrated';
      if (version !== state.version || (broken && version === '1.0.0'))
        throw new UpdateError('UNHEALTHY', 'unhealthy');
    },
    revert: async (previous) => {
      state.events.push('revert');
      state.version = previous;
    },
    restoreData: async () => {
      state.events.push('restoreData');
      state.data = pending;
    },
    cleanup: async () => undefined,
  };
  return { target, state };
}

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'jamrelay-update-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function engine(target: UpdateTarget, request = github(['2.0.0'])) {
  const store = new UpdateStore(directory);
  return {
    store,
    dependencies: {
      store,
      target,
      request,
      keys: [publicKey],
      log: () => undefined,
      confirm: async () => true,
    },
  };
}
const stable = { channel: 'stable' as const };

describe('release selection and authenticity', () => {
  it('follows channels and SemVer order', async () => {
    const request = github(['1.9.0', '1.10.0', '2.0.0-beta.1', '2.0.0-nightly.1']);
    const versions = async (channel: 'stable' | 'beta' | 'nightly') =>
      (await listReleases(request, channel)).map((release) => release.version);
    expect(await versions('stable')).toEqual(['1.10.0', '1.9.0']);
    expect((await versions('beta'))[0]).toBe('2.0.0-beta.1');
    expect(await versions('nightly')).toContain('2.0.0-nightly.1');
  });

  it('refuses without a trusted key, with a bad signature and with a corrupted package', async () => {
    const [release] = await listReleases(github(['2.0.0']), 'stable');
    await expect(loadManifest(github(['2.0.0']), release!, [])).rejects.toMatchObject({
      code: 'NO_TRUSTED_KEY',
    });
    await expect(
      loadManifest(github(['2.0.0'], { manifest: true }), release!, [publicKey]),
    ).rejects.toMatchObject({ code: 'BAD_SIGNATURE' });
    const manifest = await loadManifest(github(['2.0.0']), release!, [publicKey]);
    const target = join(directory, 'jamrelay.tgz');
    await expect(
      downloadPackage(github(['2.0.0'], { package: true }), release!, manifest, target),
    ).rejects.toMatchObject({ code: 'CORRUPT_ARTIFACT' });
    expect(existsSync(target)).toBe(false);
  });

  it('reports network loss without touching the installation', async () => {
    const { target, state } = fakeTarget();
    const offline = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(update(engine(target, offline).dependencies, stable)).rejects.toMatchObject({
      code: 'NETWORK',
    });
    expect(state.events).toEqual([]);
  });

  it('refuses a downgrade', async () => {
    const { target } = fakeTarget();
    await expect(
      check(engine(target, github(['0.9.0'])).dependencies, { ...stable, version: '0.9.0' }),
    ).rejects.toMatchObject({ code: 'DOWNGRADE' });
  });
});

describe('update and rollback', () => {
  it('updates in order and records history', async () => {
    const { target, state } = fakeTarget();
    const { dependencies, store } = engine(target);
    expect((await update(dependencies, stable)).outcome).toBe('succeeded');
    expect(state.events).toEqual([
      'prepare',
      'stop',
      'backup',
      'validate',
      'apply',
      'start',
      'verify',
    ]);
    expect(state.version).toBe('2.0.0');
    expect(store.journal()).toBeUndefined();
    expect(store.history()).toMatchObject([{ from: '1.0.0', to: '2.0.0', outcome: 'succeeded' }]);
  });

  it('changes nothing on a dry run or a refused confirmation', async () => {
    const { target, state } = fakeTarget();
    const { dependencies } = engine(target);
    expect((await update(dependencies, { ...stable, dryRun: true })).outcome).toBe('dry_run');
    expect((await update({ ...dependencies, confirm: async () => false }, stable)).outcome).toBe(
      'cancelled',
    );
    expect(state.events).toEqual([]);
  });

  it.each(['stop', 'backup', 'validate', 'apply', 'start', 'verify'] as Step[])(
    'returns to a running previous release when %s fails',
    async (fail) => {
      const { target, state } = fakeTarget({ fail });
      const { dependencies, store } = engine(target);
      await expect(update(dependencies, stable)).rejects.toMatchObject({ code: 'ROLLED_BACK' });
      expect(state).toMatchObject({ version: '1.0.0', running: true });
      expect(store.journal()).toBeUndefined();
      expect(store.history().at(-1)).toMatchObject({ outcome: 'rolled_back' });
    },
  );

  it('keeps the server untouched when the download fails', async () => {
    const { target, state } = fakeTarget({ fail: 'prepare' });
    await expect(update(engine(target).dependencies, stable)).rejects.toMatchObject({
      code: 'ROLLED_BACK',
    });
    expect(state.events).toEqual(['prepare']);
  });

  it('restores data only when the old release cannot use the migrated data', async () => {
    const harmless = fakeTarget({ fail: 'verify' });
    await expect(update(engine(harmless.target).dependencies, stable)).rejects.toThrow();
    expect(harmless.state.events).not.toContain('restoreData');

    const migrated = fakeTarget({ fail: 'verify', dataBreaksOldRelease: true });
    await rm(directory, { recursive: true, force: true });
    await expect(update(engine(migrated.target).dependencies, stable)).rejects.toMatchObject({
      code: 'ROLLED_BACK',
    });
    expect(migrated.state).toMatchObject({ version: '1.0.0', data: 'original' });
  });

  it('refuses to start over an interrupted update and finishes it with rollback', async () => {
    const { target, state } = fakeTarget();
    const { dependencies, store } = engine(target);
    state.version = '2.0.0';
    store.saveJournal({
      id: 'x',
      from: '1.0.0',
      to: '2.0.0',
      startedAt: new Date().toISOString(),
      phase: 'started',
      backup: directory,
      previous: '1.0.0',
    });
    await expect(update(dependencies, stable)).rejects.toMatchObject({ code: 'INTERRUPTED' });
    await rollback({ ...dependencies, confirm: async () => true });
    expect(state.version).toBe('1.0.0');
    expect(store.journal()).toBeUndefined();
  });

  it('undoes the last successful update while keeping newer data', async () => {
    const { target, state } = fakeTarget();
    const { dependencies } = engine(target);
    await update(dependencies, stable);
    state.data = 'written after the update';
    await rollback({ ...dependencies, confirm: async () => true });
    expect(state).toMatchObject({ version: '1.0.0', data: 'written after the update' });
    await expect(rollback({ ...dependencies, confirm: async () => true })).rejects.toMatchObject({
      code: 'NOTHING_TO_ROLLBACK',
    });
  });

  it('refuses without disk space and while another update holds the lock', async () => {
    const { target, state } = fakeTarget();
    const { dependencies, store } = engine(target);
    await expect(
      update({ ...dependencies, target: { ...target, requiredSpace: async () => 1e18 } }, stable),
    ).rejects.toMatchObject({ code: 'NO_SPACE' });
    const unlock = await store.lock();
    await expect(update(dependencies, stable)).rejects.toMatchObject({ code: 'LOCKED' });
    await unlock();
    expect(state.events).toEqual([]);
  });

  it('keeps only the newest backups', async () => {
    const store = new UpdateStore(directory);
    for (const id of ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01'])
      store.backupDirectory(id);
    expect(await store.prune(3)).toEqual(['2026-01-01']);
  });
});

describe('Docker Compose target', () => {
  const deployment = {
    type: 'docker' as const,
    projectDirectory: '.',
    composeFiles: ['compose.yml'],
    project: 'jamrelay',
    service: 'app',
  };

  it('retags the image the compose file already names and never edits the files', async () => {
    const commands: string[] = [];
    const target = new DockerTarget(deployment, async (_command, args) => {
      const line = args.join(' ');
      commands.push(line);
      if (line.endsWith('config --format json')) return JSON.stringify({ services: { app: {} } });
      return '';
    });
    await target.apply({ image: { digest: 'sha256:abc' } } as any);
    await target.start();
    expect(commands).toContain('tag ghcr.io/makkiattooo/jamrelay@sha256:abc jamrelay-app');
    expect(commands.at(-1)).toContain('up -d --no-deps --no-build --force-recreate app');
    expect(commands.join('\n')).not.toContain('docker.sock');
  });

  it('writes the backup from a stopped container and refuses an empty one', async () => {
    const backup = join(directory, 'backup');
    new UpdateStore(directory).backupDirectory('seed');
    await import('node:fs/promises').then((fs) => fs.mkdir(backup));
    writeFileSync(join(directory, 'compose.yml'), 'services: {}');
    let produce = false;
    const target = new DockerTarget(
      { ...deployment, projectDirectory: directory },
      async (_command, args) => {
        const line = args.join(' ');
        if (line.includes('ps -a -q')) return 'c1';
        if (args[0] === 'inspect')
          return JSON.stringify([
            { Image: 'sha256:0123', Mounts: [{ Destination: '/data', Name: 'jamrelay_data' }] },
          ]);
        if (args[0] === 'run' && produce) writeFileSync(join(backup, 'data.tar.gz'), 'tar');
        return '';
      },
    );
    await expect(target.backup(backup)).rejects.toMatchObject({ code: 'BACKUP_FAILED' });
    produce = true;
    expect(await target.backup(backup)).toBe('jamrelay-rollback:0123');
    expect(readFileSync(join(backup, 'config-0'), 'utf8')).toBe('services: {}');
  });

  it('finds unlabeled 1.2.0 containers by asking them', async () => {
    const found = await detectDocker(async (_command, args) => {
      if (args[0] === 'ps') return 'c1';
      if (args[0] === 'exec') return 'jamrelay\n';
      return JSON.stringify([
        {
          Id: 'c1',
          State: { Running: true },
          Config: {
            Labels: {
              'com.docker.compose.project': 'jamrelay',
              'com.docker.compose.service': 'app',
              'com.docker.compose.project.working_dir': '/srv/jamrelay',
              'com.docker.compose.project.config_files': '/srv/jamrelay/compose.legacy.yml',
            },
          },
        },
      ]);
    });
    expect(found).toMatchObject([{ service: 'app', project: 'jamrelay' }]);
  });
});
