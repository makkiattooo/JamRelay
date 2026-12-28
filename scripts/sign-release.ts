// Signs the draft release that the tag workflow created, with the key kept on this machine.
//   git checkout v2.0.1 && npm ci && npm run release:sign -- v2.0.1
// Downloads the package and image digest, writes the signed manifest and uploads it.
// The release stays a draft: publishing it is a separate, deliberate step.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { INSTALLERS } from './build-installers.js';

const tag = process.argv[2];
if (!tag || !/^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag))
  throw new Error('Usage: release:sign -- v<version>');

const read = (command: string, args: string[]) => execFileSync(command, args).toString().trim();
const version = JSON.parse(await readFile('package.json', 'utf8')).version as string;
const commit = read('git', ['rev-parse', `${tag}^{commit}`]);
if (tag !== `v${version}` || read('git', ['rev-parse', 'HEAD']) !== commit)
  throw new Error(`Check out ${tag} first; the manifest must describe exactly that commit.`);

const work = await mkdtemp(join(tmpdir(), 'jamrelay-sign-'));
try {
  execFileSync(
    'gh',
    [
      'release',
      'download',
      tag,
      '--dir',
      work,
      ...['*.tgz', 'image-digest.txt', ...INSTALLERS].flatMap((name) => ['-p', name]),
    ],
    { stdio: 'inherit' },
  );
  const archive = (await readdir(work)).find((name) => name.endsWith('.tgz'));
  if (!archive) throw new Error('The draft has no package.');
  const digest = (await readFile(join(work, 'image-digest.txt'), 'utf8')).trim();
  execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/release.ts', 'manifest', join(work, archive), digest],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        RELEASE_COMMIT: commit,
        RELEASE_SIGNING_KEY_FILE:
          process.env.RELEASE_SIGNING_KEY_FILE ??
          join(homedir(), '.jamrelay-release', 'release-signing.pem'),
      },
    },
  );
  // The installers were rebuilt here from the tagged commit: the draft must hold the same bytes.
  for (const name of INSTALLERS)
    if (!(await readFile(join(work, name))).equals(await readFile(join('dist-release', name))))
      throw new Error(`${name} in the draft was not built from ${tag}. Nothing was uploaded.`);
  execFileSync(
    'gh',
    [
      'release',
      'upload',
      tag,
      'dist-release/manifest.json',
      'dist-release/manifest.json.sig',
      'dist-release/SHA256SUMS',
    ],
    { stdio: 'inherit' },
  );
  console.log(`Signed. Review the draft, then publish it: gh release edit ${tag} --draft=false`);
} finally {
  await rm(work, { recursive: true, force: true });
}
