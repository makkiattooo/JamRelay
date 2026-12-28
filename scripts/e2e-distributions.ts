// install.sh in clean containers of real distributions, as a normal user and without Node.js:
// the pinned Node.js comes from nodejs.org, JamRelay from a test-signed release of this checkout.
//   node --import tsx scripts/e2e-distributions.ts [--platform linux/arm64] [image ...]
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildInstallers } from './build-installers.js';
import { publicKey, ReleaseServer, windows } from '../tests/fixtures/installer.js';

const debian = 'apt-get update -qq && apt-get install -qqy curl ca-certificates >/dev/null';
const IMAGES: Record<string, string> = {
  'ubuntu:22.04': debian,
  'ubuntu:24.04': debian,
  'debian:12': debian,
  'debian:13': debian,
  'fedora:latest': 'dnf -qy install tar gzip util-linux >/dev/null',
  'redhat/ubi9': 'dnf -qy install tar gzip shadow-utils >/dev/null',
  'archlinux:latest': 'true',
};
const args = process.argv.slice(2);
const platform = args[0] === '--platform' ? args.splice(0, 2)[1]! : undefined;
const images = args.length ? args : Object.keys(IMAGES);

const work = mkdtempSync(join(tmpdir(), 'jamrelay-distributions-'));
const release = await new ReleaseServer().start();
// Containers reach this machine under another name than 127.0.0.1, where the server listens.
const gateway = createServer((request, response) => {
  const file = `${release.url}${request.url}`;
  void fetch(file).then(async (answer) =>
    response.writeHead(answer.status).end(Buffer.from(await answer.arrayBuffer())),
  );
});
await new Promise<void>((resolve) => gateway.listen(0, '0.0.0.0', resolve));
const url = `http://host.docker.internal:${(gateway.address() as AddressInfo).port}`;

const inside = `set -eu
(. /etc/os-release; echo "$PRETTY_NAME, $(uname -m)")
cd ~
bash /scripts/install.sh --yes
PATH="$HOME/.local/bin:$PATH"
test "$(jamrelay --version)" = "$VERSION"
jamrelay health
grep -q jamrelay ~/.bashrc
bash /scripts/install.sh --yes | grep 'up to date'
bash /scripts/uninstall.sh --yes
test ! -e ~/.local/lib/jamrelay
test -s ~/.local/share/jamrelay/jamrelay.db
`;

try {
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
  const npm = windows
    ? [process.execPath, join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')]
    : ['npm'];
  execFileSync(npm[0]!, [...npm.slice(1), 'pack', '--silent', '--pack-destination', work]);
  release.publish(version, readFileSync(join(work, `jamrelay-${version}.tgz`)));
  await buildInstallers(work, {
    keys: [publicKey],
    releases: `${url}/releases`,
    api: `${url}/api`,
    insecureLocalServer: true,
  });
  writeFileSync(join(work, 'inside.sh'), inside);
  chmodSync(work, 0o755);
  const results = await Promise.all(
    images.map(
      (image) =>
        new Promise<boolean>((resolve) => {
          const prepare = `${IMAGES[image] ?? 'true'} && useradd -m -s /bin/bash tester && su tester -c "VERSION=${version} bash /scripts/inside.sh"`;
          execFile(
            'docker',
            [
              'run',
              '--rm',
              '--init',
              ...(platform ? ['--platform', platform] : []),
              '--add-host',
              'host.docker.internal:host-gateway',
              '-v',
              `${work}:/scripts:ro`,
              image,
              'bash',
              '-c',
              prepare,
            ],
            { timeout: 15 * 60_000, maxBuffer: 1e8 },
            (error, stdout, stderr) => {
              console.log(`== ${image} ${platform ?? ''}: ${error ? 'FAIL' : 'PASS'}`);
              console.log(error ? stdout + stderr : stdout.split('\n')[0]);
              resolve(!error);
            },
          );
        }),
    ),
  );
  if (results.includes(false)) process.exitCode = 1;
} finally {
  gateway.closeAllConnections();
  gateway.close();
  await release.stop();
  await rm(work, { recursive: true, force: true });
}
