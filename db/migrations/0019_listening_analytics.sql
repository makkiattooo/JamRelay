-- Imported Spotify export data is distinct from API observations.
-- Never overwrite either source or persist account names, IPs, user agents or skip flags.
CREATE TABLE imported_playback (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT,
  ended_at INTEGER NOT NULL,
  listened_ms INTEGER NOT NULL CHECK(listened_ms >= 0),
  platform TEXT,
  imported_at INTEGER NOT NULL
);
CREATE INDEX idx_imported_playback_account_time ON imported_playback(connection_id,ended_at,id);
CREATE INDEX idx_imported_playback_track ON imported_playback(connection_id,track_id,ended_at);
CREATE TABLE listening_imports (
  connection_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL CHECK(last_at >= first_at),
  imported_at INTEGER NOT NULL,
  row_count INTEGER NOT NULL CHECK(row_count > 0),
  PRIMARY KEY(connection_id,fingerprint)
) WITHOUT ROWID;
CREATE INDEX idx_listening_import_ranges ON listening_imports(connection_id,first_at,last_at);
-- Retire live monitoring without dropping historical measurements.
INSERT OR IGNORE INTO playback_events(session_id,at,kind)
 SELECT id,last_at,'interrupted' FROM playback_sessions WHERE ended_at IS NULL;
UPDATE playback_sessions SET ended_at=last_at,end_reason='interrupted' WHERE ended_at IS NULL;

CREATE INDEX idx_listening_analytics_track ON listening_events(connection_id,provider_track_id,occurred_at DESC,id);
