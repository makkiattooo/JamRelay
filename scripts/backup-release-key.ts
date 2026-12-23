// Writes a passphrase encrypted copy of the release signing key and proves it can be recovered.
//   npm run release:backup-key -- G:\jamrelay-key            (backup)
//   npm run release:backup-key -- --verify G:\jamrelay-key   (check an existing backup)
// The passphrase is typed by you and is never stored.
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { TRUSTED_RELEASE_KEYS } from '../src/update/keys.js';

const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify');
const target = args.find((arg) => !arg.startsWith('--'));
if (!target || !process.stdin.isTTY) {
  console.error('Run in a terminal: release:backup-key -- [--verify] <directory>');
  process.exit(2);
}

function ask(question: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    terminal.question(question, (answer) => {
      terminal.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

const publicOf = (key: ReturnType<typeof createPrivateKey>) =>
  createPublicKey(key).export({ type: 'spki', format: 'pem' }) as string;
const trusted = (pem: string) => TRUSTED_RELEASE_KEYS.some((key) => key.trim() === pem.trim());

const copy = join(target, 'release-signing.encrypted.pem');
const passphrase = await ask('Passphrase (12+ characters): ');

if (!verifyOnly) {
  if (passphrase.length < 12) throw new Error('Use at least 12 characters.');
  if ((await ask('Repeat the passphrase: ')) !== passphrase)
    throw new Error('The passphrases differ.');
  if (existsSync(copy)) throw new Error(`${copy} already exists; it was not overwritten.`);
  const source = join(homedir(), '.jamrelay-release', 'release-signing.pem');
  const key = createPrivateKey(await readFile(source, 'utf8'));
  if (!trusted(publicOf(key))) throw new Error('This key is not the one the updater trusts.');
  await mkdir(target, { recursive: true });
  await writeFile(
    copy,
    key.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }),
    { flag: 'wx', mode: 0o600 },
  );
}

// Recovery check: read back from the backup medium and compare with the trusted public key.
const stored = await readFile(copy);
const recovered = createPrivateKey({ key: stored, format: 'pem', passphrase });
if (!trusted(publicOf(recovered))) throw new Error('The backup does not match the trusted key.');
console.log(`Backup verified: ${copy}`);
console.log(`SHA-256: ${createHash('sha256').update(stored).digest('hex')}`);
