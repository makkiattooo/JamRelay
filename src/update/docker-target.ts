import { copyFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import semver from 'semver';
import { UpdateError } from './errors.js';
import type { Run } from './exec.js';
import { IMAGE_REPOSITORY, type Manifest, type Release } from './releases.js';
import type { Deployment } from './store.js';
import type { UpdateTarget } from './target.js';

type Docker = Extract<Deployment, { type: 'docker' }>;

const ROLLBACK_TAG = 'jamrelay-rollback';
const HEALTH_PROBE = `fetch('http://127.0.0.1:'+(process.env.PORT||5267)+'/health').then(r=>r.json()).then(h=>process.stdout.write(JSON.stringify(h)))`;
const MCP_PROBE = `fetch('http://127.0.0.1:'+(process.env.PORT||5267)+'/mcp',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>process.stdout.write(String(r.status)))`;

/**
 * Drives Docker Compose from the host. The application container never gets the Docker
 * socket. The new image is tagged with the name the compose file already uses, so the
 * existing files, volumes, environment and endpoints stay exactly as they are.
 */
export class DockerTarget implements UpdateTarget {
  readonly type = 'docker' as const;
  constructor(
    private readonly deployment: Docker,
    private readonly run: Run,
    private readonly wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  private compose(...args: string[]) {
    const files = this.deployment.composeFiles.flatMap((file) => ['-f', file]);
    return this.run(
      'docker',
      [
        'compose',
        '--project-directory',
        this.deployment.projectDirectory,
        '-p',
        this.deployment.project,
        ...files,
        ...args,
      ],
      { cwd: this.deployment.projectDirectory },
    );
  }

  private async container() {
    const id = (await this.compose('ps', '-a', '-q', this.deployment.service))
      .trim()
      .split('\n')[0];
    if (!id)
      throw new UpdateError(
        'NO_CONTAINER',
        `Compose service "${this.deployment.service}" has no container. Start it once first.`,
      );
    const [info] = JSON.parse(await this.run('docker', ['inspect', id])) as any[];
    return info;
  }

  private async image() {
    const config = JSON.parse(await this.compose('config', '--format', 'json'));
    const service = config.services?.[this.deployment.service];
    if (!service) throw new UpdateError('NO_SERVICE', 'The compose service no longer exists.');
    return String(service.image ?? `${this.deployment.project}-${this.deployment.service}`);
  }

  private async volume() {
    const mount = (await this.container()).Mounts?.find((m: any) => m.Destination === '/data');
    if (!mount) throw new UpdateError('NO_VOLUME', 'The container has no persistent /data mount.');
    return String(mount.Name ?? mount.Source);
  }

  async currentVersion() {
    const info = await this.container();
    if (info.State?.Running)
      try {
        const health = JSON.parse(await this.exec(HEALTH_PROBE));
        if (semver.valid(health.version)) return health.version as string;
      } catch {
        // fall back to the image label
      }
    const label = info.Config?.Labels?.['org.opencontainers.image.version'];
    if (semver.valid(label)) return label as string;
    throw new UpdateError('UNKNOWN_VERSION', 'The running version could not be determined.');
  }

  private exec(script: string) {
    return this.compose('exec', '-T', this.deployment.service, 'node', '-e', script);
  }

  private newImage(manifest: Manifest) {
    return `${IMAGE_REPOSITORY}@${manifest.image.digest}`;
  }

  async requiredSpace() {
    // Image layers plus a compressed copy of the data.
    return 1_500_000_000;
  }

  async prepare(_release: Release, manifest: Manifest) {
    await this.run('docker', ['pull', this.newImage(manifest)]);
    const [image] = JSON.parse(
      await this.run('docker', ['image', 'inspect', this.newImage(manifest)]),
    ) as any[];
    const labels = image?.Config?.Labels ?? {};
    if (labels['org.opencontainers.image.version'] !== manifest.version)
      throw new UpdateError('CORRUPT_ARTIFACT', 'The image does not carry the signed version.');
  }

  async stop() {
    // SIGTERM makes the server refuse new changes and drain running ones.
    await this.compose('stop', '-t', '30', this.deployment.service);
  }

  private tar(image: string, volume: string, host: string, script: string) {
    return this.run('docker', [
      'run',
      '--rm',
      '--network',
      'none',
      '--user',
      '0',
      '--entrypoint',
      'sh',
      '-v',
      `${volume}:/data`,
      '-v',
      `${resolve(host)}:/backup`,
      image,
      '-c',
      script,
    ]);
  }

  async backup(directory: string) {
    const info = await this.container();
    const previous = `${ROLLBACK_TAG}:${String(info.Image).replace('sha256:', '').slice(0, 20)}`;
    await this.run('docker', ['tag', String(info.Image), previous]);
    await this.tar(
      previous,
      await this.volume(),
      directory,
      'tar -czf /backup/data.tar.gz -C /data . && tar -tzf /backup/data.tar.gz >/dev/null',
    );
    if (
      !existsSync(join(directory, 'data.tar.gz')) ||
      !statSync(join(directory, 'data.tar.gz')).size
    )
      throw new UpdateError(
        'BACKUP_FAILED',
        'The data backup was not written. Nothing was changed.',
      );
    const names = [...this.deployment.composeFiles, '.env'];
    names.forEach((name, index) => {
      const source = resolve(this.deployment.projectDirectory, name);
      if (existsSync(source)) copyFileSync(source, join(directory, `config-${index}`));
    });
    return previous;
  }

  async validateMigration(manifest: Manifest, backup: string) {
    const copy = `jamrelay-migration-check-${process.pid}`;
    const image = await this.image();
    const previous = `${ROLLBACK_TAG}:check`;
    await this.run('docker', ['tag', String((await this.container()).Image), previous]);
    await this.run('docker', ['volume', 'create', copy]);
    try {
      await this.tar(
        this.newImage(manifest),
        copy,
        backup,
        'tar -xzf /backup/data.tar.gz -C /data',
      );
      await this.run('docker', ['tag', this.newImage(manifest), image]);
      // Same environment and mounts as the service, but on the throwaway volume.
      await this.compose(
        'run',
        '--rm',
        '--no-deps',
        '-T',
        '-v',
        `${copy}:/data`,
        this.deployment.service,
        'migrate',
      );
    } finally {
      await this.run('docker', ['tag', previous, image]).catch(() => undefined);
      await this.run('docker', ['volume', 'rm', '-f', copy]).catch(() => undefined);
    }
  }

  async apply(manifest: Manifest) {
    await this.run('docker', ['tag', this.newImage(manifest), await this.image()]);
  }

  async start() {
    await this.compose(
      'up',
      '-d',
      '--no-deps',
      '--no-build',
      '--force-recreate',
      this.deployment.service,
    );
  }

  async verify(version: string) {
    let seen = 'no answer';
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        const health = JSON.parse(await this.exec(HEALTH_PROBE));
        seen = `version ${health.version}, status ${health.status}`;
        if (health.status === 'ok' && health.version === version) {
          const status = (await this.exec(MCP_PROBE)).trim();
          if (status !== '401')
            throw new UpdateError(
              'SMOKE_FAILED',
              `MCP endpoint answered ${status} instead of 401.`,
            );
          return;
        }
      } catch (error) {
        if (error instanceof UpdateError && error.code === 'SMOKE_FAILED') throw error;
      }
      await this.wait(2000);
    }
    throw new UpdateError('UNHEALTHY', `Release ${version} did not become healthy (${seen}).`);
  }

  async revert(previous: string) {
    await this.run('docker', ['tag', previous, await this.image()]);
  }

  async restoreData(backup: string) {
    await this.tar(
      await this.image(),
      await this.volume(),
      backup,
      'test -s /backup/data.tar.gz && find /data -mindepth 1 -delete && tar -xzf /backup/data.tar.gz -C /data',
    );
  }

  async cleanup(keep: string[]) {
    const tags = (
      await this.run('docker', [
        'image',
        'ls',
        ROLLBACK_TAG,
        '--format',
        '{{.Repository}}:{{.Tag}}',
      ])
    )
      .split('\n')
      .filter((tag) => tag && !keep.includes(tag));
    // Untagging only: Docker keeps layers that are still in use.
    for (const tag of tags) await this.run('docker', ['image', 'rm', tag]).catch(() => undefined);
  }
}

/** Finds the JamRelay compose service on this host from the labels Compose writes. */
export async function detectDocker(run: Run): Promise<Docker[]> {
  const ids = (
    await run('docker', ['ps', '-a', '-q', '--filter', 'label=com.docker.compose.service'])
  )
    .split('\n')
    .filter(Boolean);
  if (!ids.length) return [];
  const containers = JSON.parse(await run('docker', ['inspect', ...ids])) as any[];
  const found: Docker[] = [];
  for (const container of containers) {
    const labels = container.Config?.Labels ?? {};
    if (labels['com.docker.compose.oneoff'] === 'True') continue;
    // Images up to 1.2.0 carry no OCI labels; ask the running container what it is.
    const isJamRelay =
      labels['org.opencontainers.image.title'] === 'JamRelay' ||
      (container.State?.Running &&
        (
          await run('docker', [
            'exec',
            String(container.Id),
            'node',
            '-p',
            "require('/app/package.json').name",
          ]).catch(() => '')
        ).trim() === 'jamrelay');
    if (!isJamRelay) continue;
    found.push({
      type: 'docker',
      projectDirectory: String(labels['com.docker.compose.project.working_dir']),
      composeFiles: String(labels['com.docker.compose.project.config_files']).split(','),
      project: String(labels['com.docker.compose.project']),
      service: String(labels['com.docker.compose.service']),
    });
  }
  return found;
}
