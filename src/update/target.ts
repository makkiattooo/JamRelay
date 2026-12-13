import type { Manifest, Release } from './releases.js';

/**
 * One installation method. The engine owns ordering, journalling and rollback; a target
 * only knows how to move its own kind of deployment.
 */
export interface UpdateTarget {
  readonly type: 'docker' | 'npm' | 'source';
  currentVersion(): Promise<string>;
  /** Bytes the update needs, for the disk space check. */
  requiredSpace(manifest: Manifest): Promise<number>;
  /** Downloads and verifies the new release while the old one keeps running. */
  prepare(release: Release, manifest: Manifest, backup: string): Promise<void>;
  /** Stops accepting work and waits for running operations to finish. */
  stop(): Promise<void>;
  /** Copies data and configuration; returns what `revert` needs to restore the old release. */
  backup(directory: string): Promise<string>;
  /** Proves on a copy of the data that the new release can migrate it. */
  validateMigration(manifest: Manifest, backup: string): Promise<void>;
  apply(manifest: Manifest, backup: string): Promise<void>;
  start(): Promise<void>;
  /** Health and MCP checks. Throws when the running release is not the expected one. */
  verify(version: string): Promise<void>;
  /** Puts the previous program back. Must be safe to call more than once. */
  revert(previous: string, backup: string): Promise<void>;
  /** Replaces the data with the copy taken by `backup`. */
  restoreData(backup: string): Promise<void>;
  cleanup(keep: string[]): Promise<void>;
}
