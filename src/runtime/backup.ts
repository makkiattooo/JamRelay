import {
  chmod,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  lstat,
  writeFile,
} from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { APP_VERSION } from '../version.js';
import path from 'node:path';
import { openSqlite } from './sqlite.js';

export type ApplicationBackupOptions = {
  databasePath: string;
  outputDir: string;
  credentialFiles: Array<{ name: string; path: string }>;
};

export type ApplicationBackupResult = {
  outputDir: string;
  files: Array<{ name: string; bytes: number }>;
};

export type ApplicationBackupSummary = {
  name: string;
  createdAt: string;
  version: string;
  bytes: number;
  valid: boolean;
};

async function sha256(file: string) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

export async function createApplicationBackup(
  options: ApplicationBackupOptions,
): Promise<ApplicationBackupResult> {
  const databasePath = path.resolve(options.databasePath);
  const outputDir = path.resolve(options.outputDir);
  if (!existsSync(databasePath)) throw new Error('State DB does not exist.');
  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  const destinationDb = path.join(outputDir, 'jamrelay.db');
  const source = openSqlite(databasePath, { readOnly: true });
  try {
    const escaped = destinationDb.replaceAll("'", "''");
    source.exec(`VACUUM INTO '${escaped}'`);
  } finally {
    source.close();
  }
  await chmod(destinationDb, 0o600);
  const included: Array<{ name: string; bytes: number }> = [
    { name: 'jamrelay.db', bytes: (await stat(destinationDb)).size },
  ];
  for (const file of options.credentialFiles) {
    const sourcePath = path.resolve(file.path);
    if (!existsSync(sourcePath)) continue;
    const destination = path.join(outputDir, file.name);
    await copyFile(sourcePath, destination);
    await chmod(destination, 0o600);
    included.push({ name: file.name, bytes: (await stat(destination)).size });
  }
  const hashed = await Promise.all(
    included.map(async (file) => ({
      ...file,
      sha256: await sha256(path.join(outputDir, file.name)),
    })),
  );
  await writeFile(
    path.join(outputDir, 'manifest.json'),
    JSON.stringify(
      {
        format: 1,
        created_at: new Date().toISOString(),
        schema: 'application-consistent-sqlite-vacuum',
        app_version: APP_VERSION,
        encryption_key_included: false,
        files: hashed,
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600 },
  );
  return { outputDir, files: included };
}

export async function listApplicationBackups(
  baseOutputDir: string,
): Promise<ApplicationBackupSummary[]> {
  const root = path.resolve(baseOutputDir);
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const summaries: ApplicationBackupSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, entry.name);
    const manifestPath = path.join(directory, 'manifest.json');
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
        created_at?: unknown;
        files?: unknown;
        app_version?: unknown;
        encryption_key_included?: unknown;
      };
      const files = Array.isArray(manifest.files) ? manifest.files : [];
      const inspected = await Promise.all(
        files.map(async (file: any) => {
          if (
            typeof file?.name !== 'string' ||
            !file.name ||
            /[\\/]/.test(file.name) ||
            file.name === '.' ||
            file.name === '..' ||
            !Number.isSafeInteger(file.bytes) ||
            file.bytes < 0
          )
            return { bytes: 0, valid: false };
          try {
            const info = await lstat(path.join(directory, file.name));
            return {
              bytes: info.size,
              valid:
                info.isFile() &&
                info.size === file.bytes &&
                (file.name !== 'jamrelay.db' || info.size > 0),
            };
          } catch {
            return { bytes: 0, valid: false };
          }
        }),
      );
      const bytes = inspected.reduce((total, file) => total + file.bytes, 0);
      summaries.push({
        name: entry.name,
        createdAt: typeof manifest.created_at === 'string' ? manifest.created_at : 'unknown',
        version: typeof manifest.app_version === 'string' ? manifest.app_version : 'unknown',
        bytes,
        valid:
          manifest.encryption_key_included === false &&
          inspected.every((file) => file.valid) &&
          files.some((file: any) => file.name === 'jamrelay.db'),
      });
    } catch {
      summaries.push({
        name: entry.name,
        createdAt: 'unknown',
        version: 'unknown',
        bytes: 0,
        valid: false,
      });
    }
  }
  return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
}

/**
 * Replaces the live state with a backup. The server must be stopped. The current
 * files are first saved next to the backup set so a wrong choice is reversible.
 */
export async function restoreApplicationBackup(options: {
  backupDir: string;
  databasePath: string;
  files: Array<{ name: string; path: string }>;
  latestMigration: string;
  safetyDir: string;
}) {
  const summaries = await listApplicationBackups(path.dirname(path.resolve(options.backupDir)));
  const name = path.basename(path.resolve(options.backupDir));
  if (!summaries.find((entry) => entry.name === name)?.valid)
    throw new Error('Backup is missing or its manifest does not match the files.');
  const source = path.join(options.backupDir, 'jamrelay.db');
  const db = openSqlite(source, { readOnly: true });
  try {
    const check = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string };
    if (check.integrity_check !== 'ok') throw new Error('Backup database failed integrity check.');
    const newest = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as {
      version: string;
    };
    if (newest.version > options.latestMigration)
      throw new Error('Backup comes from a newer JamRelay release. Upgrade before restoring.');
  } finally {
    db.close();
  }
  if (existsSync(options.databasePath))
    await createApplicationBackup({
      databasePath: options.databasePath,
      outputDir: options.safetyDir,
      credentialFiles: options.files,
    });
  const restored: string[] = [];
  // Stale WAL files would be replayed over the restored database.
  for (const suffix of ['-wal', '-shm']) await rm(options.databasePath + suffix, { force: true });
  await mkdir(path.dirname(options.databasePath), { recursive: true });
  await copyFile(source, options.databasePath);
  restored.push('jamrelay.db');
  for (const file of options.files) {
    const from = path.join(options.backupDir, file.name);
    if (!existsSync(from)) continue;
    await mkdir(path.dirname(path.resolve(file.path)), { recursive: true });
    await copyFile(from, file.path);
    await chmod(file.path, 0o600);
    restored.push(file.name);
  }
  return { restored, previousState: options.safetyDir };
}

/**
 * Everything needed to decide whether a backup can be restored: the files match the manifest
 * (and their checksums, recorded since 2.2.0), the database is intact and not from a newer release.
 */
export async function verifyApplicationBackup(backupDir: string, latestMigration: string) {
  const directory = path.resolve(backupDir);
  const name = path.basename(directory);
  const summary = (await listApplicationBackups(path.dirname(directory))).find(
    (entry) => entry.name === name,
  );
  const problems: string[] = [];
  const files: Array<{ name: string; bytes: number; checksum: string }> = [];
  let schema = 'unknown';
  if (!summary) return { name, restorable: false, problems: ['No such backup.'], files, schema };
  if (!summary.valid) problems.push('The files do not match the backup manifest.');
  try {
    const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
    for (const file of manifest.files as Array<{ name: string; bytes: number; sha256?: string }>) {
      const location = path.join(directory, path.basename(file.name));
      const checksum = !file.sha256
        ? 'not recorded'
        : existsSync(location) && (await sha256(location)) === file.sha256
          ? 'ok'
          : 'MISMATCH';
      if (checksum === 'MISMATCH') problems.push(`${file.name} changed since the backup.`);
      files.push({ name: file.name, bytes: file.bytes, checksum });
    }
    const db = openSqlite(path.join(directory, 'jamrelay.db'), { readOnly: true });
    try {
      const check = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string };
      if (check.integrity_check !== 'ok') problems.push('The database fails its integrity check.');
      const newest = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as {
        version: string;
      };
      schema = newest.version;
      if (schema > latestMigration)
        problems.push('The backup comes from a newer JamRelay release. Update before restoring.');
    } finally {
      db.close();
    }
  } catch {
    problems.push('The manifest or database cannot be read.');
  }
  return {
    name,
    createdAt: summary.createdAt,
    version: summary.version,
    schema,
    restorable: problems.length === 0,
    problems,
    files,
  };
}
