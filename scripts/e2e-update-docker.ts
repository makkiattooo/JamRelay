// Real Docker Compose upgrade from a released version with `jamrelay update` and `rollback`.
// Needs Docker, git tags and a local registry:  docker run -d -p 5000:5000 registry:2
// Usage: node --import tsx scripts/e2e-update-docker.ts [from-tag]
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DockerTarget, detectDocker } from '../src/update/docker-target.js';
import { rollback, update } from '../src/update/engine.js';
import { run, type Run } from '../src/update/exec.js';
import { UpdateStore } from '../src/update/store.js';
import { TOOL_DEFINITIONS } from '../src/mcp/tools/index.js';

const from = process.argv[2] ?? 'v1.2.0';
const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
const project = `jamrelay-e2e-${process.pid}`;
const volume = `${project}-data`;
const registry = 'localhost:5000/jamrelay';
const work = mkdtempSync(join(tmpdir(), 'jamrelay-e2e-'));
const old = join(work, 'old');
mkdirSync(old);

const sh = (command: string, args: string[], input?: string) =>
  execFileSync(command, args, { input, stdio: ['pipe', 'pipe', 'inherit'] })
    .toString()
    .trim();
const compose = (...args: string[]) =>
  sh('docker', [
    'compose',
    '--project-directory',
    work,
    '-p',
    project,
    '-f',
    join(work, 'compose.yml'),
    ...args,
  ]);
const exec = (script: string) =>
  compose('exec', '-T', 'app', 'node', '--input-type=module', '-e', script);

const apiKey = randomBytes(32).toString('base64');
writeFileSync(
  join(work, '.env'),
  [
    'SPOTIFY_CLIENT_ID=e2e',
    'SPOTIFY_CLIENT_SECRET=e2e',
    'SPOTIFY_REDIRECT_URI=https://music.example/auth/providers/spotify/callback',
    `TOKEN_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
    `MCP_OAUTH_OWNER_SECRET=${randomBytes(24).toString('base64url')}`,
    'MCP_AUTH_MODE=bearer',
    `MCP_API_KEY=${apiKey}`,
    'PUBLIC_BASE_URL=https://music.example',
    'TRUST_PROXY=true',
    'MCP_OAUTH_CLIENT_ID=legacy-client',
    'MCP_OAUTH_CLIENT_SECRET=legacy-secret',
    '',
  ].join('\n'),
);
writeFileSync(
  join(work, 'compose.yml'),
  `services:
  app:
    build: ./old
    image: ${project}-app
    env_file: [.env]
    environment:
      JAMRELAY_DATA_DIR: /data
      PORT: 5267
    volumes: [data:/data]
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: [/tmp]
    healthcheck:
      test: [CMD, node, -e, "fetch('http://127.0.0.1:5267/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 2s
      retries: 30
volumes:
  data:
    name: ${volume}
`,
);

const health = () =>
  JSON.parse(
    exec(`const r = await fetch('http://127.0.0.1:5267/health'); console.log(await r.text())`),
  );
const toolCount = () =>
  Number(
    exec(`const r = await fetch('http://127.0.0.1:5267/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + process.env.MCP_API_KEY, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
const text = await r.text();
console.log(JSON.parse(text.startsWith('{') ? text : text.split('data:').pop()).result.tools.length)`),
  );
const account = () =>
  exec(`import { readFileSync } from 'node:fs';
console.log(Object.keys(JSON.parse(readFileSync('/data/provider-credentials.json', 'utf8')).records).join(','))`);

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' }) as string;

function release(releaseVersion: string, digest: string): typeof fetch {
  const base = `https://github.com/makkiattooo/JamRelay/releases/download/v${releaseVersion}`;
  const manifest = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      version: releaseVersion,
      channel: 'stable',
      commit: 'a'.repeat(40),
      publishedAt: new Date().toISOString(),
      minimumVersion: '1.0.0',
      node: '>=22.13.0',
      databaseSchema: 14,
      image: { digest },
      npm: { file: 'unused.tgz', sha256: 'a'.repeat(64), size: 1 },
    }),
  );
  const assets = ['manifest.json', 'manifest.json.sig'].map((name) => ({
    name,
    browser_download_url: `${base}/${name}`,
    size: 1,
  }));
  return (async (input: string) => {
    if (input.startsWith('https://api.github.com/'))
      return new Response(
        JSON.stringify([
          { tag_name: `v${releaseVersion}`, draft: false, prerelease: false, body: '', assets },
        ]),
      );
    return new Response(
      input.endsWith('.sig') ? sign(null, manifest, keys.privateKey).toString('base64') : manifest,
    );
  }) as unknown as typeof fetch;
}

const local: Run = (command, args, options) =>
  run(
    command,
    args.map((arg) => arg.replace('ghcr.io/makkiattooo/jamrelay', registry)),
    options,
  );

function publish(tag: string, context: string, extra: string[] = []) {
  sh('docker', ['build', '-q', '-t', `${registry}:${tag}`, ...extra, context]);
  sh('docker', ['push', '-q', `${registry}:${tag}`]);
  return sh('docker', [
    'image',
    'inspect',
    `${registry}:${tag}`,
    '--format',
    '{{index .RepoDigests 0}}',
  ]).split('@')[1]!;
}

try {
  execFileSync('sh', ['-c', `git archive ${from} | tar -x -C "${old}"`]);
  console.log(`== starting ${from}`);
  compose('up', '-d', '--build', '--wait', 'app');
  // An account connected by the old release, written with its own credential store.
  exec(`const { EncryptedCredentialStore } = await import('/app/dist/providers/credential-store.js');
await new EncryptedCredentialStore('/data/provider-credentials.json').save('spotify-default', { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600000 })`);
  const before = { version: health().version, tools: toolCount(), account: account() };
  console.log('before', before);

  const digest = publish(version, '.', ['--build-arg', `JAMRELAY_VERSION=${version}`]);
  const [deployment] = (await detectDocker(run)).filter((found) => found.project === project);
  assert.ok(deployment, 'the running compose service was not detected');
  const store = new UpdateStore(join(work, 'updates'));
  const dependencies = {
    store,
    target: new DockerTarget(deployment, local),
    request: release(version, digest),
    keys: [publicKey],
    log: (message: string) => console.log('  ', message),
    confirm: async () => true,
  };

  console.log('== update');
  await update(dependencies, { channel: 'stable' });
  assert.equal(health().version, version);
  assert.equal(account(), before.account);
  assert.equal(toolCount(), TOOL_DEFINITIONS.length);

  console.log('== rollback');
  await rollback({ ...dependencies, confirm: async () => true });
  assert.equal(health().version, before.version);
  assert.equal(toolCount(), before.tools);
  assert.equal(account(), before.account);

  console.log('== rollback with data restore after a second update');
  await update(dependencies, { channel: 'stable' });
  await rollback({ ...dependencies, confirm: async () => true }, { restoreData: true });
  assert.equal(health().version, before.version);
  assert.equal(account(), before.account);

  console.log('== a release that cannot start is rolled back');
  const broken = join(work, 'broken');
  mkdirSync(broken);
  writeFileSync(
    join(broken, 'Dockerfile'),
    `FROM ${registry}:${version}\nLABEL org.opencontainers.image.version=99.0.0\nCMD ["no-such-command"]\n`,
  );
  const brokenDigest = publish('99.0.0', broken);
  await assert.rejects(
    update({ ...dependencies, request: release('99.0.0', brokenDigest) }, { channel: 'stable' }),
    (error: { code?: string }) => error.code === 'ROLLED_BACK',
  );
  assert.equal(health().version, before.version);
  assert.equal(account(), before.account);
  console.log('Docker update end to end: PASS');
} finally {
  try {
    console.log(compose('logs', '--tail', '40', 'app'));
    compose('down', '--remove-orphans');
    sh('docker', ['volume', 'rm', '-f', volume]);
  } catch (error) {
    console.error('cleanup failed', (error as Error).message);
  }
}
