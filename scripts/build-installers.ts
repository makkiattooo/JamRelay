// Builds the one-command installers from install/src into self-contained scripts.
//   npm run installers:build [-- <output directory>]   (default: dist-release)
// The result depends only on this checkout: version, trusted keys and pinned Node.js hashes.
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TRUSTED_RELEASE_KEYS } from '../src/update/keys.js';
import { IMAGE_REPOSITORY, RELEASES_API } from '../src/update/releases.js';

/** https://nodejs.org/dist/v24.24.0/SHASUMS256.txt */
export const NODE = {
  version: '24.24.0',
  url: 'https://nodejs.org/dist',
  sha256: {
    'linux-x64': 'dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937',
    'linux-arm64': 'b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8',
    'darwin-x64': '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272',
    'darwin-arm64': 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
    'win-x64': '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc',
    'win-arm64': 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f',
  } as Record<string, string>,
};
export const INSTALLERS = ['install.sh', 'install.ps1', 'uninstall.sh', 'uninstall.ps1'] as const;

/** Tests build installers for a local server and their own key; released ones cannot be redirected. */
export type InstallerSettings = {
  version: string;
  keys: readonly string[];
  releases: string;
  api: string;
  image: string;
  node: typeof NODE;
  /** Registry key below HKCU that holds the user's PATH. */
  environmentKey: string;
  insecureLocalServer: boolean;
};

const source = (name: string) =>
  readFile(new URL(`../install/src/${name}`, import.meta.url), 'utf8').then((text) =>
    text.replaceAll('\r\n', '\n'),
  );
/** Windows PowerShell 5.1 reads scripts without a byte order mark in the ANSI code page. */
const ascii = (text: string) =>
  text.replace(
    /[^\x00-\x7f]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
const literal = (value: unknown) =>
  JSON.stringify(value).replaceAll('\\', '\\\\').replaceAll("'", "\\'");

function fill(template: string, values: Record<string, string>) {
  const text = template.replace(/@@([A-Z_]+)@@/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`No value for @@${name}@@`);
    return value;
  });
  return text;
}

export async function buildInstallers(
  directory: string,
  overrides: Partial<InstallerSettings> = {},
) {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const settings: InstallerSettings = {
    version: pkg.version,
    keys: TRUSTED_RELEASE_KEYS,
    releases: 'https://github.com/makkiattooo/JamRelay/releases',
    api: RELEASES_API,
    image: IMAGE_REPOSITORY,
    node: NODE,
    environmentKey: 'Environment',
    insecureLocalServer: false,
    ...overrides,
  };
  const bootstrap = ascii(
    fill(await source('bootstrap.mjs'), {
      CONFIG: literal({
        keys: settings.keys,
        releases: settings.releases,
        api: settings.api,
        image: settings.image,
        issues: 'https://github.com/makkiattooo/JamRelay/issues',
      }),
      MESSAGES: literal(JSON.parse(await source('messages.json'))),
    }),
  ).trimEnd();
  if (/^'@|^JAMRELAY_BOOTSTRAP$/m.test(bootstrap))
    throw new Error('bootstrap.mjs contains a line that would end the embedded text.');
  const hashes = Object.entries(settings.node.sha256);
  await mkdir(directory, { recursive: true });
  for (const name of INSTALLERS) {
    const powershell = name.endsWith('.ps1');
    const text = fill(await source(powershell ? 'install.ps1' : 'install.sh'), {
      ACTION: name.startsWith('uninstall') ? 'uninstall' : 'install',
      VERSION: settings.version,
      NODE_VERSION: settings.node.version,
      NODE_URL: settings.node.url,
      NODE_SHA_SH: hashes
        .filter(([platform]) => !platform.startsWith('win'))
        .map(([platform, hash]) => `    ${platform}) echo ${hash} ;;`)
        .join('\n'),
      NODE_SHA_PS: hashes
        .filter(([platform]) => platform.startsWith('win'))
        .map(([platform, hash]) => `  'node-v${settings.node.version}-${platform}' = '${hash}'`)
        .join('\n'),
      ENVIRONMENT_KEY: settings.environmentKey,
      TEST_PROTO: settings.insecureLocalServer ? ',http' : '',
      BOOTSTRAP: bootstrap,
    });
    if (ascii(text) !== text) throw new Error(`${name} must be plain ASCII.`);
    const path = join(directory, name);
    await writeFile(path, powershell ? text.replaceAll('\n', '\r\n') : text);
    if (!powershell) await chmod(path, 0o755);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const directory = process.argv[2] ?? fileURLToPath(new URL('../dist-release', import.meta.url));
  await buildInstallers(directory);
  console.log(`Wrote ${INSTALLERS.join(', ')} to ${directory}.`);
}
