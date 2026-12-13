import { getDatabase, isDatabaseInitialized } from './database.js';

export type AuditEntry = {
  clientId?: string;
  tool: string;
  connectionId?: string;
  target?: string;
  outcome: 'ok' | 'error';
  requestId?: string;
};

const RETAINED = 10_000;

/** Records who changed what. Identifiers only: no arguments, names or provider content. */
export function recordAudit(entry: AuditEntry) {
  if (!isDatabaseInitialized()) return;
  try {
    const db = getDatabase();
    const { lastInsertRowid } = db
      .prepare(
        'INSERT INTO audit_log (occurred_at,client_id,tool,connection_id,target,outcome,request_id) VALUES (?,?,?,?,?,?,?)',
      )
      .run(
        Date.now(),
        entry.clientId ?? null,
        entry.tool,
        entry.connectionId ?? null,
        entry.target?.slice(0, 200) ?? null,
        entry.outcome,
        entry.requestId ?? null,
      );
    db.prepare('DELETE FROM audit_log WHERE id <= ?').run(Number(lastInsertRowid) - RETAINED);
  } catch {
    // A full disk must not turn a completed provider write into a reported failure.
  }
}

export const listAudit = (limit = 100) =>
  getDatabase()
    .prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(Math.min(1000, Math.max(1, limit)));
