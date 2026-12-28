import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import semver from 'semver';
import { backgroundPid, processAlive, stopProcess } from '../runtime/background.js';
import { lockInstallation, readSettings } from '../runtime/installation.js';
import { UpdateError } from './errors.js';
import type { Run } from './exec.js';
import { downloadPackage, type Fetch, type Manifest, type Release } from './releases.js';
import type { Deployment } from './store.js';
import type { UpdateTarget } from './target.js';

type Local = Extract<Deployment, { type: 'npm' | 'source' }>;

/**
 * npm and source installations share data handling; they differ only in how the program
 * is replaced. Configuration and data stay where they are.
 */
export class LocalTarget implements UpdateTarget {
  readonly type;
  /** The server that `jamrelay setup` or `restart` started was stopped for this update. */
  private stoppedBackground = false;
  constructor(
    private readonly deployment: Local,
    private readonly run: Run,
    private readonly request: Fetch = fetch,
  ) {
    this.type = deployment.type;
  }

  private command(argv: string[]) {
    return this.run(argv[0]!, argv.slice(1));
  }

  private packageVersion() {
    return JSON.parse(readFileSync(join(this.deployment.packageRoot, 'package.json'), 'utf8'))
      .version as string;
  }

  async currentVersion() {
    const version = semver.valid(this.packageVersion());
    if (!version) throw new UpdateError('UNKNOWN_VERSION', 'The installed version is unreadable.');
    return version;
  }

  async requiredSpace(manifest: Manifest) {
    return 500_000_000 + manifest.npm.size * 20;
  }

  async prepare(release: Release, manifest: Manifest, backup: string) {
    if (this.deployment.type === 'npm') {
      await downloadPackage(this.request, release, manifest, join(backup, manifest.npm.file));
      return;
    }
    const git = (...args: string[]) => this.run('git', args, { cwd: this.deployment.packageRoot });
    if ((await git('status', '--porcelain', '--untracked-files=no')).trim())
      throw new UpdateError(
        'DIRTY_TREE',
        'The source checkout has local changes. Commit or remove them before updating.',
      );
    await git('fetch', '--tags', 'origin');
    const commit = (await git('rev-parse', `refs/tags/v${manifest.version}^{commit}`)).trim();
    if (commit !== manifest.commit)
      throw new UpdateError(
        'CORRUPT_ARTIFACT',
        'The git tag does not point to the signed commit. Nothing was changed.',
      );
  }

  async stop() {
    if (this.deployment.stopCommand) await this.command(this.deployment.stopCommand);
    else await this.stopBackground();
    try {
      (await lockInstallation(this.deployment.configPath, 40_000))();
    } catch {
      throw new UpdateError(
        'SERVER_RUNNING',
        'JamRelay is still running. Stop it first, or register stop and start commands.',
      );
    }
  }

  /** Without registered commands, the built-in background server is stopped and started again. */
  private async stopBackground() {
    const data = this.deployment.dataDirectory;
    const pid = backgroundPid(data);
    if (!pid || !processAlive(pid)) return;
    // The number may have been reused after a crash: only a held lock proves it is JamRelay.
    const free = await lockInstallation(this.deployment.configPath).then(
      (unlock) => (unlock(), true),
      () => false,
    );
    if (!free) this.stoppedBackground = (await stopProcess(pid, data)) || this.stoppedBackground;
  }

  async backup(directory: string) {
    mkdirSync(directory, { recursive: true });
    if (existsSync(this.deployment.configPath))
      cpSync(this.deployment.configPath, join(directory, 'jamrelay.env'));
    if (existsSync(this.deployment.dataDirectory))
      cpSync(this.deployment.dataDirectory, join(directory, 'data'), {
        recursive: true,
        // JamRelay's own backups would make every update copy grow.
        filter: (source) => basename(source) !== 'backups',
      });
    if (this.deployment.type === 'source')
      return (
        await this.run('git', ['rev-parse', 'HEAD'], { cwd: this.deployment.packageRoot })
      ).trim();
    const packed = (
      await this.run('npm', [
        'pack',
        // Through a symbolic link npm leaves the bundled dependencies out of the package.
        realpathSync(this.deployment.packageRoot),
        '--pack-destination',
        directory,
        '--ignore-scripts',
      ])
    )
      .trim()
      .split('\n')
      .pop()!;
    return join(directory, packed);
  }

  private async install(tarball: string) {
    // The directory this program runs from, which need not be the npm prefix of this shell.
    const modules = dirname(this.deployment.packageRoot);
    const prefix =
      process.platform === 'win32'
        ? dirname(modules)
        : basename(dirname(modules)) === 'lib'
          ? resolve(modules, '../..')
          : undefined;
    const known = prefix && basename(modules) === 'node_modules';
    await this.run('npm', ['install', '-g', ...(known ? ['--prefix', prefix] : []), tarball]);
  }

  private async checkout(reference: string) {
    const cwd = this.deployment.packageRoot;
    await this.run('git', ['checkout', '--detach', reference], { cwd });
    await this.run('npm', ['ci'], { cwd });
    await this.run('npm', ['run', 'build'], { cwd });
  }

  private environment(dataDirectory: string): NodeJS.ProcessEnv {
    return {
      ...process.env,
      ...readSettings(this.deployment.configPath),
      JAMRELAY_CONFIG_PATH: this.deployment.configPath,
      JAMRELAY_DATA_DIR: dataDirectory,
      JAMRELAY_DB_PATH: join(dataDirectory, 'jamrelay.db'),
      PROVIDER_CREDENTIAL_STORE_PATH: join(dataDirectory, 'provider-credentials.json'),
      MCP_OAUTH_STORE_PATH: join(dataDirectory, 'mcp-oauth.json'),
      MCP_OAUTH_CLIENTS_PATH: join(dataDirectory, 'mcp-oauth-clients.json'),
    };
  }

  async validateMigration(manifest: Manifest, backup: string) {
    // Run the new program against a scratch copy before it replaces anything.
    const scratch = await mkdtemp(join(tmpdir(), 'jamrelay-migration-'));
    try {
      if (existsSync(join(backup, 'data')))
        cpSync(join(backup, 'data'), join(scratch, 'data'), { recursive: true });
      let entry: string;
      if (this.deployment.type === 'npm') {
        await this.run('npm', [
          'install',
          '--prefix',
          join(scratch, 'program'),
          '--ignore-scripts',
          '--no-audit',
          join(backup, manifest.npm.file),
        ]);
        entry = join(scratch, 'program', 'node_modules', 'jamrelay', 'dist', 'cli.js');
      } else {
        const worktree = join(scratch, 'source');
        const cwd = this.deployment.packageRoot;
        await this.run('git', ['worktree', 'add', '--detach', worktree, manifest.commit], { cwd });
        await this.run('npm', ['ci'], { cwd: worktree });
        await this.run('npm', ['run', 'build'], { cwd: worktree });
        entry = join(worktree, 'dist', 'cli.js');
      }
      await this.run(process.execPath, [entry, 'migrate'], {
        env: this.environment(join(scratch, 'data')),
        cwd: scratch,
      });
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
      if (this.deployment.type === 'source')
        await this.run('git', ['worktree', 'prune'], { cwd: this.deployment.packageRoot }).catch(
          () => undefined,
        );
    }
  }

  async apply(manifest: Manifest, backup: string) {
    if (this.deployment.type === 'npm') await this.install(join(backup, manifest.npm.file));
    else await this.checkout(manifest.commit);
  }

  async start() {
    if (this.deployment.startCommand) await this.command(this.deployment.startCommand);
    else if (this.stoppedBackground)
      // Fails unless the server becomes healthy, which makes the engine roll back.
      await this.run(
        process.execPath,
        [join(this.deployment.packageRoot, 'dist', 'cli.js'), 'restart'],
        { env: { ...process.env, JAMRELAY_CONFIG_PATH: this.deployment.configPath } },
      );
  }

  async verify(version: string) {
    const entry = join(this.deployment.packageRoot, 'dist', 'cli.js');
    const installed = (await this.run(process.execPath, [entry, '--version'])).trim();
    if (installed !== version)
      throw new UpdateError('UNHEALTHY', `Installed program reports ${installed}, not ${version}.`);
    if (!this.deployment.startCommand || !this.deployment.healthUrl) return;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        const health = (await (await this.request(this.deployment.healthUrl)).json()) as any;
        if (health.status === 'ok' && health.version === version) {
          const mcp = await this.request(new URL('/mcp', this.deployment.healthUrl).href, {
            method: 'POST',
          });
          if (mcp.status !== 401)
            throw new UpdateError('SMOKE_FAILED', `MCP endpoint answered ${mcp.status}.`);
          return;
        }
      } catch (error) {
        if (error instanceof UpdateError) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    throw new UpdateError('UNHEALTHY', `Release ${version} did not become healthy.`);
  }

  async revert(previous: string) {
    if (this.deployment.type === 'npm') await this.install(previous);
    else await this.checkout(previous);
  }

  async restoreData(backup: string) {
    const source = join(backup, 'data');
    if (!existsSync(source)) throw new UpdateError('BACKUP_MISSING', 'The data backup is missing.');
    rmSync(join(this.deployment.dataDirectory, 'jamrelay.db-wal'), { force: true });
    rmSync(join(this.deployment.dataDirectory, 'jamrelay.db-shm'), { force: true });
    cpSync(source, this.deployment.dataDirectory, { recursive: true, force: true });
  }

  async cleanup() {
    // Old packages live inside the backup directories, which the store prunes.
  }
}
