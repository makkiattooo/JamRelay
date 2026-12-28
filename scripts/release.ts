// Release tooling.
//   npm run release:keygen                      print a new Ed25519 key pair
//   npm run release:manifest -- <tgz> <digest>  write dist-release/manifest.json and .sig
// The manifest command also builds the one-command installers next to it. It reads the private key from RELEASE_SIGNING_KEY and COMMIT from git.
import { execFileSync } from 'node:child_process';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import semver from 'semver';
import { TRUSTED_RELEASE_KEYS } from '../src/update/keys.js';
import { manifestSchema, verifySignature } from '../src/update/releases.js';
import { buildInstallers, INSTALLERS } from './build-installers.js';

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

const [command, tarball, digest] = process.argv.slice(2);

if (command === 'keygen') {
  const pair = generateKeyPairSync('ed25519');
  console.log('Add to src/update/keys.ts (public, safe to commit):\n');
  console.log(pair.publicKey.export({ type: 'spki', format: 'pem' }));
  console.log('Store as the RELEASE_SIGNING_KEY repository secret and nowhere else:\n');
  console.log(pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
} else if (command === 'manifest' && tarball && digest) {
  const secret = process.env.RELEASE_SIGNING_KEY_FILE
    ? await readFile(process.env.RELEASE_SIGNING_KEY_FILE, 'utf8')
    : process.env.RELEASE_SIGNING_KEY;
  if (!secret) throw new Error('Set RELEASE_SIGNING_KEY or RELEASE_SIGNING_KEY_FILE.');
  const key = createPrivateKey(secret);
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const version = semver.valid(pkg.version);
  if (!version) throw new Error('package.json has no SemVer version.');
  const prerelease = String(semver.prerelease(version)?.[0] ?? '');
  const migrations = (await readdir('db/migrations')).filter((name) => name.endsWith('.sql'));
  const archive = await readFile(tarball);
  // Relative names: GNU tar takes "C:" for a remote host.
  const content = execFileSync('tar', ['-tzf', basename(tarball)], {
    cwd: dirname(tarball),
    maxBuffer: 50_000_000,
  }).toString();
  const bundled = Object.keys(pkg.dependencies).every((name) =>
    content.includes(`package/node_modules/${name}/package.json`),
  );
  if (pkg.bundleDependencies && !bundled)
    throw new Error('The package does not contain its dependencies. Run npm ci, then npm pack.');
  await buildInstallers('dist-release');
  const installers = await Promise.all(
    INSTALLERS.map(async (file) => {
      const data = await readFile(join('dist-release', file));
      return { file, sha256: sha256(data), size: data.length };
    }),
  );
  const manifest = manifestSchema.parse({
    schemaVersion: 1,
    version,
    channel: !prerelease ? 'stable' : prerelease === 'nightly' ? 'nightly' : 'beta',
    commit:
      process.env.RELEASE_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD']).toString().trim(),
    publishedAt: new Date().toISOString(),
    minimumVersion: '1.0.0',
    node: pkg.engines.node,
    databaseSchema: Math.max(...migrations.map((name) => Number(name.slice(0, 4)))),
    image: { digest },
    npm: {
      file: basename(tarball),
      sha256: sha256(archive),
      size: archive.length,
      bundled,
    },
    installers,
  });
  const raw = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const signature = sign(null, raw, key).toString('base64');
  // A release the shipped updater cannot verify would be useless; fail here instead.
  if (!verifySignature(raw, signature, TRUSTED_RELEASE_KEYS))
    throw new Error(
      `The signing key does not match src/update/keys.ts. Its public key is:\n${createPublicKey(key).export({ type: 'spki', format: 'pem' })}`,
    );
  await mkdir('dist-release', { recursive: true });
  await writeFile('dist-release/manifest.json', raw);
  await writeFile('dist-release/manifest.json.sig', signature + '\n');
  await writeFile(
    'dist-release/SHA256SUMS',
    [manifest.npm, { file: 'manifest.json', sha256: sha256(raw) }, ...installers]
      .map((item) => `${item.sha256}  ${item.file}\n`)
      .join(''),
  );
  console.log(`Signed manifest for ${version} (${manifest.channel}).`);
} else {
  console.error('Usage: release.ts keygen | manifest <package.tgz> <sha256:image-digest>');
  process.exitCode = 2;
}
