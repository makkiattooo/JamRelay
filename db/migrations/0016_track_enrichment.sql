-- JamRelay migration: track_enrichment
-- Forward-only, additive. Caches public facts about recordings; safe to empty at any time.

-- value_json is NULL when the source did not know the recording.
CREATE TABLE enrichment_cache (
  kind TEXT NOT NULL CHECK (kind IN ('features','lyrics')),
  cache_key TEXT NOT NULL,
  value_json TEXT,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (kind, cache_key)
) WITHOUT ROWID;
