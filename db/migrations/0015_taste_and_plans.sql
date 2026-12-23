-- JamRelay migration: taste_and_plans
-- Additive only. Existing rows are kept; new signal tables start empty and fill on the first sync.

ALTER TABLE listening_events ADD COLUMN artist_id TEXT;
ALTER TABLE listening_events ADD COLUMN album_id TEXT;
ALTER TABLE listening_events ADD COLUMN isrc TEXT;
ALTER TABLE listening_events ADD COLUMN context_uri TEXT;
CREATE INDEX idx_listening_events_connection_time ON listening_events(connection_id, occurred_at DESC);

-- What the music service reports about the account: top items, saved items, followed artists, playlist content.
CREATE TABLE taste_items (
  connection_id TEXT NOT NULL,
  source TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('track','artist','album')),
  item_id TEXT NOT NULL,
  uri TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  artist_id TEXT,
  album TEXT,
  album_id TEXT,
  release_date TEXT,
  duration_ms INTEGER,
  explicit INTEGER,
  isrc TEXT,
  position INTEGER NOT NULL,
  added_at INTEGER,
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (connection_id, source, item_type, item_id)
) WITHOUT ROWID;
CREATE INDEX idx_taste_items_item ON taste_items(connection_id, item_type, item_id);
CREATE INDEX idx_taste_items_artist ON taste_items(connection_id, artist_id);

CREATE TABLE sync_state (
  connection_id TEXT NOT NULL,
  source TEXT NOT NULL,
  cursor TEXT,
  revision TEXT,
  items INTEGER NOT NULL DEFAULT 0,
  truncated INTEGER NOT NULL DEFAULT 0,
  gaps INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,
  last_success_at INTEGER,
  last_error TEXT,
  last_error_at INTEGER,
  PRIMARY KEY (connection_id, source)
) WITHOUT ROWID;

CREATE TABLE preferences (
  connection_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('track','artist','album')),
  item_id TEXT NOT NULL,
  preference TEXT NOT NULL CHECK (preference IN ('like','dislike','exclude')),
  name TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (connection_id, item_type, item_id)
) WITHOUT ROWID;

-- A previewed change. apply_plan writes exactly after_json or refuses.
CREATE TABLE operation_plans (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  playlist_id TEXT,
  owner_client_id TEXT,
  base_revision TEXT,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  target_json TEXT NOT NULL DEFAULT '{}',
  summary_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ready','blocked','applying','applied','failed','interrupted','cancelled')),
  result_json TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX idx_operation_plans_recent ON operation_plans(connection_id, created_at DESC);

CREATE TABLE catalog_cache (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX idx_catalog_cache_expiry ON catalog_cache(expires_at);
