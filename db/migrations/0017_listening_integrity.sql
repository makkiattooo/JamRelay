-- Rebuild the legacy table to scope its natural key to a provider/account.
-- Preserve every existing column and row; the migration runner wraps this in a transaction.
CREATE TABLE listening_events_v2 (
  id TEXT PRIMARY KEY,
  spotify_track_id TEXT NOT NULL,
  track_uri TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT,
  occurred_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  event_type TEXT NOT NULL,
  session_id TEXT,
  progress_ms INTEGER,
  duration_ms INTEGER,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  canonical_track_id INTEGER,
  provider_id TEXT,
  connection_id TEXT,
  provider_track_id TEXT,
  provider_uri TEXT,
  artist_id TEXT,
  album_id TEXT,
  isrc TEXT,
  context_uri TEXT,
  UNIQUE(provider_id, connection_id, provider_track_id, occurred_at, source, event_type)
);
INSERT INTO listening_events_v2 SELECT * FROM listening_events;
DROP TABLE listening_events;
ALTER TABLE listening_events_v2 RENAME TO listening_events;
CREATE INDEX idx_listening_events_time ON listening_events(occurred_at DESC);
CREATE INDEX idx_listening_events_track ON listening_events(spotify_track_id, occurred_at DESC);
CREATE INDEX idx_listening_events_artist ON listening_events(artist, occurred_at DESC);
CREATE INDEX idx_listening_events_canonical_track ON listening_events(canonical_track_id, occurred_at DESC);
CREATE INDEX idx_listening_events_provider ON listening_events(provider_id, connection_id, occurred_at DESC);
CREATE INDEX idx_listening_events_provider_track ON listening_events(provider_id, connection_id, provider_track_id, occurred_at DESC);
CREATE INDEX idx_listening_events_connection_time ON listening_events(connection_id, occurred_at DESC);
CREATE INDEX idx_listening_events_played_time ON listening_events(connection_id, occurred_at DESC, id) WHERE event_type='played';

ALTER TABLE sync_state ADD COLUMN history_pages INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_state ADD COLUMN history_received INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_state ADD COLUMN history_rejected INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_state ADD COLUMN history_stop_reason TEXT;
ALTER TABLE sync_state ADD COLUMN history_bootstrap_limited INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_state ADD COLUMN retry_at INTEGER;
