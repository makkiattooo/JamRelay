CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  occurred_at INTEGER NOT NULL,
  client_id TEXT,
  tool TEXT NOT NULL,
  connection_id TEXT,
  target TEXT,
  outcome TEXT NOT NULL,
  request_id TEXT
);
CREATE INDEX audit_log_time ON audit_log (occurred_at);
