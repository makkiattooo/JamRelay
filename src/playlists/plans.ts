import { randomUUID } from 'node:crypto';
import { toolContext } from '../mcp/context.js';
import { requireDatabase } from '../taste/history.js';
import type { PlaylistTarget } from './writer.js';

export const PLAN_TTL_MS = 24 * 3_600_000;
export type PlanStatus =
  'ready' | 'blocked' | 'applying' | 'applied' | 'failed' | 'interrupted' | 'cancelled';
export type NewPlaylist = { name: string; description?: string; public: boolean };
export type StoredPlan = {
  id: string;
  kind: string;
  target: PlaylistTarget;
  playlistId: string | null;
  create: NewPlaylist | null;
  allowEmpty: boolean;
  before: string[];
  after: string[];
  summary: Record<string, unknown>;
  status: PlanStatus;
  result: Record<string, unknown> | null;
  createdAt: number;
  expiresAt: number;
};

export class PlanError extends Error {
  constructor(
    readonly code:
      'PLAN_NOT_FOUND' | 'PLAN_EXPIRED' | 'PLAN_BLOCKED' | 'PLAN_NOT_READY' | 'PLAYLIST_CHANGED',
    message: string,
  ) {
    super(message);
  }
}

export function savePlan(
  input: Pick<StoredPlan, 'kind' | 'target' | 'playlistId' | 'before' | 'after' | 'summary'> & {
    create?: NewPlaylist;
    allowEmpty?: boolean;
    blocked?: boolean;
    revision?: string | null;
  },
): string {
  const id = `plan_${randomUUID()}`;
  const now = Date.now();
  requireDatabase()
    .prepare(
      `INSERT INTO operation_plans (id,kind,provider_id,connection_id,playlist_id,owner_client_id,
       base_revision,before_json,after_json,target_json,summary_json,status,created_at,expires_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      input.kind,
      input.target.provider,
      input.target.connection_id,
      input.playlistId,
      toolContext.get()?.mcpAccess?.clientId ?? null,
      input.revision ?? null,
      JSON.stringify(input.before),
      JSON.stringify(input.after),
      JSON.stringify({ create: input.create, allowEmpty: input.allowEmpty }),
      JSON.stringify(input.summary),
      input.blocked ? 'blocked' : 'ready',
      now,
      now + PLAN_TTL_MS,
    );
  return id;
}

const visible = (row: any) => {
  const access = toolContext.get()?.mcpAccess;
  return !access || Boolean(access.connectionIds?.includes(row.connection_id));
};

const decode = (row: any): StoredPlan => {
  const extra = JSON.parse(row.target_json);
  return {
    id: row.id,
    kind: row.kind,
    target: { provider: row.provider_id, connection_id: row.connection_id },
    playlistId: row.playlist_id,
    create: extra.create ?? null,
    allowEmpty: Boolean(extra.allowEmpty),
    before: JSON.parse(row.before_json),
    after: JSON.parse(row.after_json),
    summary: JSON.parse(row.summary_json),
    status: row.status,
    result: row.result_json ? JSON.parse(row.result_json) : null,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
};

export function loadPlan(id: string): StoredPlan {
  const row = requireDatabase().prepare('SELECT * FROM operation_plans WHERE id=?').get(id) as any;
  if (!row || !visible(row)) throw new PlanError('PLAN_NOT_FOUND', `No plan ${id}.`);
  return decode(row);
}

export function listPlans(limit = 20) {
  const access = toolContext.get()?.mcpAccess;
  const ids = access?.connectionIds ?? [];
  const filter = access ? `WHERE connection_id IN (${ids.map(() => '?').join(',') || 'NULL'})` : '';
  return (
    requireDatabase()
      .prepare(
        `SELECT id,kind,status,playlist_id playlistId,created_at createdAt,expires_at expiresAt
         FROM operation_plans ${filter} ORDER BY created_at DESC LIMIT ?`,
      )
      .all(...(access ? ids : []), limit) as any[]
  ).map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status === 'ready' && row.expiresAt < Date.now() ? 'expired' : row.status,
    playlist_id: row.playlistId,
    created_at: new Date(row.createdAt).toISOString(),
  }));
}

/** Moves a plan to a new status only from one of the given ones, so two callers cannot both apply it. */
export function claimPlan(id: string, from: PlanStatus[], to: PlanStatus): boolean {
  return (
    requireDatabase()
      .prepare(
        `UPDATE operation_plans SET status=? WHERE id=? AND status IN (${from.map(() => '?').join(',')})`,
      )
      .run(to, id, ...from).changes === 1
  );
}

export function finishPlan(
  id: string,
  status: PlanStatus,
  result: Record<string, unknown>,
  playlistId?: string | null,
) {
  requireDatabase()
    .prepare(
      `UPDATE operation_plans SET status=?,result_json=?,finished_at=?,playlist_id=COALESCE(?,playlist_id) WHERE id=?`,
    )
    .run(status, JSON.stringify(result), Date.now(), playlistId ?? null, id);
}

/** Remembers a created playlist at once, so a crash cannot make a retry create a second one. */
export const setPlanPlaylist = (id: string, playlistId: string) =>
  requireDatabase()
    .prepare('UPDATE operation_plans SET playlist_id=? WHERE id=?')
    .run(playlistId, id);

/** Called at startup: a plan still marked as running belonged to a process that is gone. */
export function recoverInterruptedPlans(): number {
  const db = requireDatabase();
  db.prepare("DELETE FROM operation_plans WHERE created_at<? AND status<>'interrupted'").run(
    Date.now() - 30 * 24 * 3_600_000,
  );
  return Number(
    db.prepare("UPDATE operation_plans SET status='interrupted' WHERE status='applying'").run()
      .changes,
  );
}
