import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { readdir, rm, statfs } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { atomicJson, readJson } from '../cli/state.js';
import { UpdateError } from './errors.js';

const lockfile = createRequire(import.meta.url)('proper-lockfile');

/** Per user and independent of the working directory, so every shell sees the same state. */
export function updateDirectory() {
  if (process.env.JAMRELAY_UPDATE_DIR) return process.env.JAMRELAY_UPDATE_DIR;
  const home = homedir();
  if (process.platform === 'win32') return join(process.env.APPDATA || home, 'JamRelay', 'updates');
  return join(process.env.XDG_STATE_HOME || join(home, '.local', 'state'), 'jamrelay', 'updates');
}

export const deploymentSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('docker'),
    projectDirectory: z.string().min(1),
    composeFiles: z.array(z.string().min(1)).min(1),
    project: z.string().min(1),
    service: z.string().min(1),
  }),
  z.object({
    type: z.enum(['npm', 'source']),
    packageRoot: z.string().min(1),
    configPath: z.string().min(1),
    dataDirectory: z.string().min(1),
    /** Optional service manager commands, as argument vectors (no shell). */
    stopCommand: z.array(z.string()).optional(),
    startCommand: z.array(z.string()).optional(),
    healthUrl: z.string().url().optional(),
  }),
]);
export type Deployment = z.infer<typeof deploymentSchema>;

export const journalSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  startedAt: z.string(),
  /** Ordered: a later phase means more has to be undone. */
  phase: z.enum(['preparing', 'stopped', 'applied', 'started']),
  backup: z.string(),
  /** What the target needs to put the previous release back. */
  previous: z.string(),
});
export type Journal = z.infer<typeof journalSchema>;

export type HistoryEntry = {
  id: string;
  at: string;
  action: 'update' | 'rollback';
  from: string;
  to: string;
  outcome: 'succeeded' | 'rolled_back' | 'failed';
  backup?: string;
  previous?: string;
  detail?: string;
};

export class UpdateStore {
  constructor(readonly directory = updateDirectory()) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  }

  private path = (name: string) => join(this.directory, name);

  async lock(): Promise<() => Promise<void>> {
    try {
      return await lockfile.lock(this.directory, {
        lockfilePath: this.path('update.lock'),
        stale: 60_000,
        update: 10_000,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ELOCKED')
        throw new UpdateError('LOCKED', 'Another update or rollback is already running.');
      throw error;
    }
  }

  deployment(): Deployment | undefined {
    if (!existsSync(this.path('deployment.json'))) return undefined;
    return deploymentSchema.parse(readJson(this.path('deployment.json')));
  }
  saveDeployment(value: Deployment) {
    atomicJson(this.path('deployment.json'), deploymentSchema.parse(value));
  }

  journal(): Journal | undefined {
    if (!existsSync(this.path('journal.json'))) return undefined;
    return journalSchema.parse(readJson(this.path('journal.json')));
  }
  saveJournal(value: Journal) {
    atomicJson(this.path('journal.json'), value);
  }
  clearJournal() {
    rmSync(this.path('journal.json'), { force: true });
  }

  record(entry: HistoryEntry) {
    appendFileSync(this.path('history.jsonl'), JSON.stringify(entry) + '\n', { mode: 0o600 });
  }
  history(): HistoryEntry[] {
    if (!existsSync(this.path('history.jsonl'))) return [];
    return readFileSync(this.path('history.jsonl'), 'utf8')
      .split('\n')
      .flatMap((line) => {
        try {
          return line ? [JSON.parse(line) as HistoryEntry] : [];
        } catch {
          return []; // a line cut short by a crash
        }
      });
  }

  backupDirectory(id: string) {
    const directory = join(this.directory, 'backups', id);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return directory;
  }

  async requireFreeSpace(bytes: number) {
    const info = await statfs(this.directory);
    const free = info.bavail * info.bsize;
    if (free < bytes)
      throw new UpdateError(
        'NO_SPACE',
        `Not enough free disk space: ${Math.round(free / 1e6)} MB available, ${Math.round(bytes / 1e6)} MB needed.`,
      );
  }

  /** Keeps the newest backups; ids start with a timestamp, so name order is age order. */
  async prune(keep = 3): Promise<string[]> {
    const root = join(this.directory, 'backups');
    if (!existsSync(root)) return [];
    const names = (await readdir(root)).sort().reverse();
    const inUse = this.journal()?.id;
    const removed = names.slice(keep).filter((name) => name !== inUse);
    for (const name of removed) await rm(join(root, name), { recursive: true, force: true });
    return removed;
  }
}
