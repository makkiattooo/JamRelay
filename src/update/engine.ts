import semver from 'semver';
import { UpdateError } from './errors.js';
import {
  listReleases,
  loadManifest,
  type Channel,
  type Fetch,
  type Manifest,
  type Release,
} from './releases.js';
import type { Journal, UpdateStore } from './store.js';
import type { UpdateTarget } from './target.js';

export type EngineDependencies = {
  store: UpdateStore;
  target: UpdateTarget;
  request: Fetch;
  keys: readonly string[];
  log: (message: string) => void;
  /** Return false to abort before anything changes. */
  confirm: (plan: Plan) => Promise<boolean>;
};

export type Plan = {
  from: string;
  to: string;
  channel: Channel;
  notes: string;
  migrates: boolean;
  available: boolean;
};

type Selection = { plan: Plan; release?: Release; manifest?: Manifest };

export type UpdateOptions = { channel: Channel; version?: string; dryRun?: boolean };

/** Newest schema this program knows; a release with a higher one migrates the database. */
export const currentSchema = async () =>
  Number((await import('../db/database.js')).getExpectedSchemaVersion().slice(0, 4));

export async function check(
  dependencies: Pick<EngineDependencies, 'target' | 'request' | 'keys'>,
  options: UpdateOptions,
): Promise<Selection> {
  const from = await dependencies.target.currentVersion();
  const releases = await listReleases(
    dependencies.request,
    // An explicitly requested version may come from any channel.
    options.version ? 'nightly' : options.channel,
  );
  const release = options.version
    ? releases.find((candidate) => candidate.version === semver.valid(options.version))
    : releases[0];
  if (options.version && !release)
    throw new UpdateError('UNKNOWN_VERSION', `No published release ${options.version} exists.`);
  const base = { from, channel: options.channel };
  if (!release || !semver.gt(release.version, from)) {
    if (options.version && release && semver.lt(release.version, from))
      throw new UpdateError(
        'DOWNGRADE',
        `${release.version} is older than ${from}. Use jamrelay rollback instead of installing an old release.`,
      );
    return {
      plan: { ...base, to: release?.version ?? from, notes: '', migrates: false, available: false },
    };
  }
  const manifest = await loadManifest(dependencies.request, release, dependencies.keys);
  if (semver.lt(from, manifest.minimumVersion))
    throw new UpdateError(
      'INCOMPATIBLE',
      `${manifest.version} can only be installed from ${manifest.minimumVersion} or newer. Update to that version first.`,
    );
  if (
    dependencies.target.type !== 'docker' &&
    !semver.satisfies(process.versions.node, manifest.node)
  )
    throw new UpdateError(
      'INCOMPATIBLE',
      `${manifest.version} needs Node.js ${manifest.node}; this host runs ${process.versions.node}.`,
    );
  return {
    release,
    manifest,
    plan: {
      ...base,
      to: manifest.version,
      notes: release.notes,
      migrates: manifest.databaseSchema > (await currentSchema()),
      available: true,
    },
  };
}

export type Result = {
  outcome: 'up_to_date' | 'dry_run' | 'cancelled' | 'succeeded';
  plan: Plan;
};

export async function update(
  dependencies: EngineDependencies,
  options: UpdateOptions,
): Promise<Result> {
  const { store, target, log } = dependencies;
  const unlock = await store.lock();
  try {
    if (store.journal())
      throw new UpdateError(
        'INTERRUPTED',
        'A previous update did not finish. Run jamrelay rollback to restore the last working release.',
      );
    log('Checking GitHub releases');
    const { plan, release, manifest } = await check(dependencies, options);
    if (!plan.available || !release || !manifest) return { outcome: 'up_to_date', plan };
    await store.requireFreeSpace(await target.requiredSpace(manifest));
    if (options.dryRun) return { outcome: 'dry_run', plan };
    if (!(await dependencies.confirm(plan))) return { outcome: 'cancelled', plan };

    const id = `${new Date().toISOString().replace(/[.:]/g, '-')}-${plan.to}`;
    const backup = store.backupDirectory(id);
    const journal: Journal = {
      id,
      from: plan.from,
      to: plan.to,
      startedAt: new Date().toISOString(),
      phase: 'preparing',
      backup,
      previous: '',
    };
    const phase = (value: Journal['phase']) => store.saveJournal({ ...journal, phase: value });
    const interrupted = () => log('Interrupted. Run jamrelay rollback before doing anything else.');
    process.once('SIGINT', interrupted);
    try {
      phase('preparing');
      log(`Downloading and verifying ${plan.to}`);
      await target.prepare(release, manifest, backup);
      log('Stopping the server');
      phase('stopped');
      await target.stop();
      log('Backing up data and configuration');
      journal.previous = await target.backup(backup);
      phase('stopped');
      log('Validating migrations on a copy of the data');
      await target.validateMigration(manifest, backup);
      log(`Installing ${plan.to}`);
      phase('applied');
      await target.apply(manifest, backup);
      log('Starting the new release');
      phase('started');
      await target.start();
      log('Running health and MCP checks');
      await target.verify(plan.to);
    } catch (error) {
      const reason = error instanceof UpdateError ? error.message : 'unexpected error';
      log(`Update failed: ${reason}`);
      const restored = await recover(dependencies);
      store.record({
        id,
        at: new Date().toISOString(),
        action: 'update',
        from: plan.from,
        to: plan.to,
        outcome: restored ? 'rolled_back' : 'failed',
        backup,
        detail: reason,
      });
      throw new UpdateError(
        restored ? 'ROLLED_BACK' : 'ROLLBACK_FAILED',
        restored
          ? `${reason} The previous release ${plan.from} is running again.`
          : `${reason} Automatic rollback also failed. The backup is in ${backup}; see docs/operations/updating.md.`,
      );
    } finally {
      process.off('SIGINT', interrupted);
    }
    store.clearJournal();
    store.record({
      id,
      at: new Date().toISOString(),
      action: 'update',
      from: plan.from,
      to: plan.to,
      outcome: 'succeeded',
      backup,
      previous: journal.previous,
    });
    await store.prune();
    await target.cleanup(
      store
        .history()
        .slice(-3)
        .flatMap((entry) => (entry.previous ? [entry.previous] : [])),
    );
    return { outcome: 'succeeded', plan };
  } finally {
    await unlock();
  }
}

/**
 * Undoes the journalled update. The old program is started on the current data first;
 * the backup is only restored when it cannot run, because restoring discards newer data.
 */
async function recover(dependencies: EngineDependencies): Promise<boolean> {
  const { store, target, log } = dependencies;
  const journal = store.journal();
  if (!journal) return true;
  try {
    if (journal.phase !== 'preparing') {
      log(`Restoring ${journal.from}`);
      // Without a `previous` handle nothing was replaced yet; the old release just restarts.
      if (journal.previous) await target.revert(journal.previous, journal.backup);
      try {
        await target.start();
        await target.verify(journal.from);
      } catch (error) {
        if (journal.phase !== 'started') throw error;
        log('The previous release cannot use the migrated data; restoring the backup');
        await target.stop();
        await target.restoreData(journal.backup);
        await target.start();
        await target.verify(journal.from);
      }
    }
    store.clearJournal();
    return true;
  } catch (error) {
    log(`Rollback failed: ${error instanceof UpdateError ? error.message : 'unexpected error'}`);
    return false;
  }
}

/** `jamrelay rollback`: finishes an interrupted update, or undoes the last successful one. */
export async function rollback(
  dependencies: Omit<EngineDependencies, 'confirm'> & {
    confirm: (from: string, to: string, restoresData: boolean) => Promise<boolean>;
  },
  options: { restoreData?: boolean } = {},
) {
  const { store, target, log } = dependencies;
  const unlock = await store.lock();
  try {
    const journal = store.journal();
    if (journal) {
      log(`An update to ${journal.to} was interrupted during "${journal.phase}"`);
      const restored = await recover(dependencies as unknown as EngineDependencies);
      store.record({
        id: journal.id,
        at: new Date().toISOString(),
        action: 'rollback',
        from: journal.to,
        to: journal.from,
        outcome: restored ? 'succeeded' : 'failed',
        backup: journal.backup,
      });
      if (!restored)
        throw new UpdateError(
          'ROLLBACK_FAILED',
          `Rollback failed. The backup is in ${journal.backup}; see docs/operations/updating.md.`,
        );
      return { from: journal.to, to: journal.from };
    }
    const last = store
      .history()
      .reverse()
      .find((entry) => entry.outcome === 'succeeded');
    if (!last || last.action !== 'update' || !last.previous || !last.backup)
      throw new UpdateError('NOTHING_TO_ROLLBACK', 'There is no successful update to undo.');
    if (!(await dependencies.confirm(last.to, last.from, Boolean(options.restoreData))))
      return undefined;
    log('Stopping the server');
    await target.stop();
    const current = store.backupDirectory(
      `${new Date().toISOString().replace(/[.:]/g, '-')}-pre-rollback`,
    );
    const replaced = await target.backup(current);
    try {
      await target.revert(last.previous, last.backup);
      if (options.restoreData) await target.restoreData(last.backup);
      await target.start();
      await target.verify(last.from);
    } catch (error) {
      log('Rollback did not produce a healthy server; returning to the release that was running');
      await target.stop().catch(() => undefined);
      await target.revert(replaced, current);
      await target.restoreData(current);
      await target.start();
      throw new UpdateError(
        'ROLLBACK_FAILED',
        `${error instanceof UpdateError ? error.message : 'Rollback failed.'} ${last.to} was kept.${
          options.restoreData
            ? ''
            : ' If the old release cannot read the data, retry with --restore-data.'
        }`,
      );
    }
    store.record({
      id: last.id,
      at: new Date().toISOString(),
      action: 'rollback',
      from: last.to,
      to: last.from,
      outcome: 'succeeded',
      backup: current,
      detail: options.restoreData ? 'data restored' : 'data kept',
    });
    return { from: last.to, to: last.from };
  } finally {
    await unlock();
  }
}
