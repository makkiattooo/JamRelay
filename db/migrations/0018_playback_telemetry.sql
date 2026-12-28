-- Separate observations from provider-reported play events; no historical listens are invented.
CREATE TABLE playback_sessions (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  track_uri TEXT NOT NULL,
  title TEXT NOT NULL,
  artists_json TEXT NOT NULL,
  album TEXT,
  album_id TEXT,
  isrc TEXT,
  duration_ms INTEGER NOT NULL,
  device_key TEXT NOT NULL,
  device_type TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  ended_at INTEGER,
  end_reason TEXT,
  start_position_ms INTEGER NOT NULL,
  last_position_ms INTEGER NOT NULL,
  listened_ms INTEGER NOT NULL DEFAULT 0 CHECK(listened_ms >= 0)
);
CREATE INDEX idx_playback_sessions_account_time ON playback_sessions(connection_id, started_at, last_at);
CREATE INDEX idx_playback_sessions_open ON playback_sessions(connection_id) WHERE ended_at IS NULL;
CREATE TABLE playback_intervals (
  session_id TEXT NOT NULL REFERENCES playback_sessions(id) ON DELETE CASCADE,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL CHECK(end_at > start_at),
  listened_ms INTEGER NOT NULL CHECK(listened_ms > 0 AND listened_ms <= end_at - start_at),
  PRIMARY KEY(session_id,start_at)
) WITHOUT ROWID;
CREATE INDEX idx_playback_intervals_time ON playback_intervals(start_at,end_at);
CREATE TABLE playback_events (
  session_id TEXT NOT NULL REFERENCES playback_sessions(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('pause','resume','seek_forward','seek_backward','probable_skip','likely_completed','repeat','device_change','gap','stopped','interrupted','track_changed')),
  from_ms INTEGER,
  to_ms INTEGER,
  PRIMARY KEY(session_id,at,kind)
) WITHOUT ROWID;
CREATE INDEX idx_playback_events_time ON playback_events(at);
