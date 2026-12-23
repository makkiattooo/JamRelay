# Narzędzia MCP

Wszystkie narzędzia, które serwer może udostępnić. Klient widzi tylko te, na które pozwala profil i jego uprawnienia. Narzędzia zmieniające dane domyślnie pokazują podgląd, jeśli mają `dry_run`. Opisy narzędzi są po angielsku, tak jak widzi je asystent AI.

## Odczyt

### build_session_queue

Read-only deterministic queue plan from a playlist; never writes Spotify queue.

Uprawnienie: `personalization.read`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | tak      |
| `max_tracks`              | integer | nie      |
| `target_duration_minutes` | number  | nie      |
| `min_artist_gap`          | integer | nie      |
| `seed`                    | integer | nie      |

### chapterize_playlist

Analyze the existing playlist order into deterministic narrative chapters. Read-only for Spotify.

Uprawnienie: `playlist.read`.

| Parametr                 | Typ                                             | Wymagany |
| ------------------------ | ----------------------------------------------- | -------- |
| `playlist_id`            | string                                          | tak      |
| `style`                  | `narrative`, `balanced`, `energy`, `album_like` | nie      |
| `target_chapter_minutes` | integer                                         | nie      |
| `min_chapter_minutes`    | integer                                         | nie      |
| `max_chapter_minutes`    | integer                                         | nie      |
| `chapter_count`          | integer                                         | nie      |
| `regenerate_titles`      | boolean                                         | nie      |
| `save`                   | boolean                                         | nie      |

### check_saved_tracks

Return an exact input-to-saved mapping using current /me/library/contains.

Uprawnienie: `library.read`.

| Parametr                  | Typ            | Wymagany |
| ------------------------- | -------------- | -------- |
| `track_ids`               | list of string | tak      |
| `connection_id`           | string         | nie      |
| `provider`                | string         | nie      |
| `preferred_connection_id` | string         | nie      |
| `read_fallback`           | boolean        | nie      |

### compare_playlists

Read-only efficient URI, artist, album and duration comparison.

Uprawnienie: `personalization.read`.

| Parametr        | Typ    | Wymagany |
| --------------- | ------ | -------- |
| `playlist_id_a` | string | tak      |
| `playlist_id_b` | string | tak      |

### dry_run_playlist_operation

Read-only planner for supported smart playlist operations; performs zero Spotify writes.

Uprawnienie: `playlist.read`.

| Parametr           | Typ                                                                                                          | Wymagany |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | -------- |
| `playlist_id`      | string                                                                                                       | tak      |
| `operation`        | `semantic_deduplicate`, `smart_shuffle`, `balance_artists`, `limit_artist_share`, `smart_insert`, `optimize` | tak      |
| `max_artist_share` | number                                                                                                       | nie      |
| `min_artist_gap`   | integer                                                                                                      | nie      |
| `min_album_gap`    | integer                                                                                                      | nie      |
| `seed`             | integer                                                                                                      | nie      |

### estimate_operation_cost

Read-only conservative Spotify API request estimate; no financial pricing.

Uprawnienie: `playlist.read`.

| Parametr      | Typ     | Wymagany |
| ------------- | ------- | -------- |
| `playlist_id` | string  | nie      |
| `operation`   | string  | tak      |
| `track_count` | integer | nie      |

### export_playlist

Export provider-neutral canonical playlist data without credentials or provider calls.

Uprawnienie: `playlist.read`.

| Parametr   | Typ                          | Wymagany |
| ---------- | ---------------------------- | -------- |
| `format`   | `json`, `csv`, `m3u8`, `txt` | tak      |
| `playlist` | object                       | tak      |

### find_playlist_by_name

Find all current-user playlists matching a normalized name across all pages.

Uprawnienie: `playlist.read`.

| Parametr | Typ    | Wymagany |
| -------- | ------ | -------- |
| `name`   | string | tak      |

### find_track_exact

Resolve a track by deterministic title/artist/album/year scoring; returns matched, ambiguous, or unmatched.

Uprawnienie: `library.read`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `title`  | string  | tak      |
| `artist` | string  | tak      |
| `album`  | string  | nie      |
| `year`   | integer | nie      |

### get_artist

Get a provider artist by ID, URI, or URL.

Uprawnienie: `catalog.read`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `artist_id`               | string  | tak      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_capabilities

Describe supported provider operations and explain unavailable capabilities.

Uprawnienie: `diagnostics.read`. Dostępne także w profilu `essential`.

| Parametr        | Typ    | Wymagany |
| --------------- | ------ | -------- |
| `provider`      | string | nie      |
| `connection_id` | string | nie      |

### get_connections

List compact provider connection summaries without credentials.

Uprawnienie: `diagnostics.read`. Dostępne także w profilu `essential`.

Bez parametrów.

### get_currently_playing

Get the currently playing track or episode; 204 is returned as inactive playback.

Uprawnienie: `playback.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_devices

List Spotify Connect devices.

Uprawnienie: `playback.read`.

Bez parametrów.

### get_job_status

Inspect a durable bulk job with bounded item pagination.

Uprawnienie: `playlist.read`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `job_id` | integer | tak      |
| `offset` | integer | nie      |
| `limit`  | integer | nie      |

### get_my_playlists

List compact playlists; all=true fetches all pages up to the server safety cap.

Uprawnienie: `playlist.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `limit`                   | integer | nie      |
| `offset`                  | integer | nie      |
| `all`                     | boolean | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_playback_state

Get playback state and normalize either a track or episode item.

Uprawnienie: `playback.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_playlist

Get playlist metadata.

Uprawnienie: `playlist.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | tak      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_playlist_chapters

Read the latest saved chapter set and report whether the playlist order has changed.

Uprawnienie: `playlist.read`.

| Parametr         | Typ    | Wymagany |
| ---------------- | ------ | -------- |
| `playlist_id`    | string | nie      |
| `chapter_set_id` | string | nie      |

### get_playlist_stats

Fetches all playlist items and computes local aggregates.

Uprawnienie: `playlist.read`.

| Parametr      | Typ    | Wymagany |
| ------------- | ------ | -------- |
| `playlist_id` | string | tak      |

### get_playlist_tracks

Read normalized playlist items using current /items; maximum page size is 50.

Uprawnienie: `playlist.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | tak      |
| `limit`                   | integer | nie      |
| `offset`                  | integer | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_rate_limit_status

Inspect persisted provider rate-limit scopes.

Uprawnienie: `diagnostics.read`.

| Parametr        | Typ    | Wymagany |
| --------------- | ------ | -------- |
| `provider`      | string | nie      |
| `scope`         | string | nie      |
| `connection_id` | string | nie      |

### get_recent_api_errors

Inspect bounded, normalized API error history.

Uprawnienie: `diagnostics.read`.

| Parametr          | Typ     | Wymagany |
| ----------------- | ------- | -------- |
| `limit`           | integer | nie      |
| `provider`        | string  | nie      |
| `status_code`     | integer | nie      |
| `unresolved_only` | boolean | nie      |
| `connection_id`   | string  | nie      |

### get_recently_played

Read recent history; before and after cannot be combined.

Uprawnienie: `library.read`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `limit`                   | integer | nie      |
| `before`                  | integer | nie      |
| `after`                   | integer | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_saved_tracks

Read saved tracks with pagination.

Uprawnienie: `library.read`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `limit`                   | integer | nie      |
| `offset`                  | integer | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### get_server_info

JamRelay version, supported MCP revisions, active tool profile and this client's capabilities.

Uprawnienie: `diagnostics.read`. Dostępne także w profilu `essential`.

Bez parametrów.

### get_state_diagnostics

Return authenticated, bounded State DB health counters.

Uprawnienie: `diagnostics.read`.

| Parametr        | Typ    | Wymagany |
| --------------- | ------ | -------- |
| `provider`      | string | nie      |
| `connection_id` | string | nie      |

### get_top_artists

Read personalized top Spotify items; Spotify maximum is 50.

Uprawnienie: `library.read`.

| Parametr                  | Typ                                      | Wymagany |
| ------------------------- | ---------------------------------------- | -------- |
| `time_range`              | `short_term`, `medium_term`, `long_term` | nie      |
| `limit`                   | integer                                  | nie      |
| `offset`                  | integer                                  | nie      |
| `connection_id`           | string                                   | nie      |
| `provider`                | string                                   | nie      |
| `preferred_connection_id` | string                                   | nie      |
| `read_fallback`           | boolean                                  | nie      |

### get_top_tracks

Read personalized top Spotify items; Spotify maximum is 50.

Uprawnienie: `library.read`.

| Parametr                  | Typ                                      | Wymagany |
| ------------------------- | ---------------------------------------- | -------- |
| `time_range`              | `short_term`, `medium_term`, `long_term` | nie      |
| `limit`                   | integer                                  | nie      |
| `offset`                  | integer                                  | nie      |
| `connection_id`           | string                                   | nie      |
| `provider`                | string                                   | nie      |
| `preferred_connection_id` | string                                   | nie      |
| `read_fallback`           | boolean                                  | nie      |

### get_track

Get a provider track by ID, URI, or URL.

Uprawnienie: `catalog.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `track_id`                | string  | tak      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### list_jobs

List bounded durable job summaries.

Uprawnienie: `playlist.read`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `offset` | integer | nie      |
| `limit`  | integer | nie      |

### plan_playlist_transfer

Create an explainable cross-provider transfer plan. Dry-run only; performs zero destination writes.

Uprawnienie: `transfer.plan`.

| Parametr                    | Typ     | Wymagany |
| --------------------------- | ------- | -------- |
| `source_connection_id`      | string  | tak      |
| `source_playlist_id`        | string  | tak      |
| `destination_connection_id` | string  | tak      |
| `destination_provider`      | string  | nie      |
| `start_position`            | integer | nie      |
| `max_tracks`                | integer | nie      |

### playlist_diff

Read-only linear diff between a playlist and a durable snapshot.

Uprawnienie: `playlist.read`.

| Parametr      | Typ    | Wymagany |
| ------------- | ------ | -------- |
| `playlist_id` | string | tak      |
| `snapshot_id` | string | tak      |

### playlist_health_report

Read-only deterministic playlist health analysis; never mutates a provider.

Uprawnienie: `playlist.read`.

| Parametr      | Typ    | Wymagany |
| ------------- | ------ | -------- |
| `playlist_id` | string | tak      |

### playlist_rules_engine

Read-only deterministic rule evaluation; never mutates Spotify.

Uprawnienie: `playlist.read`.

| Parametr      | Typ            | Wymagany |
| ------------- | -------------- | -------- |
| `playlist_id` | string         | tak      |
| `rules`       | list of object | tak      |
| `dry_run`     | boolean        | nie      |

### preview_playlist_import

Parse and validate provider-neutral playlist data. This operation never writes to a provider.

Uprawnienie: `playlist.read`.

| Parametr  | Typ                          | Wymagany |
| --------- | ---------------------------- | -------- |
| `format`  | `json`, `csv`, `m3u8`, `txt` | tak      |
| `content` | string                       | tak      |

### rank_playlist_tracks

Read-only explainable local affinity/freshness ranking; no Spotify popularity fallback.

Uprawnienie: `personalization.read`.

| Parametr       | Typ                                                        | Wymagany |
| -------------- | ---------------------------------------------------------- | -------- |
| `playlist_id`  | string                                                     | tak      |
| `ranking_mode` | `affinity`, `freshness`, `rediscovery`, `recent_frequency` | nie      |

### search_albums

Search the selected provider catalog with current pagination.

Uprawnienie: `catalog.read`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `query`                   | string  | tak      |
| `limit`                   | integer | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### search_artists

Search the selected provider catalog with current pagination.

Uprawnienie: `catalog.read`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `query`                   | string  | tak      |
| `limit`                   | integer | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### search_tracks

Search the selected provider catalog with current pagination.

Uprawnienie: `catalog.read`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `query`                   | string  | tak      |
| `limit`                   | integer | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |
| `read_fallback`           | boolean | nie      |

### session_history

Read locally observed playback history with provenance; does not claim complete Spotify history.

Uprawnienie: `personalization.read`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `since`  | integer | nie      |
| `until`  | integer | nie      |
| `limit`  | integer | nie      |
| `artist` | string  | nie      |
| `track`  | string  | nie      |
| `source` | string  | nie      |

### smart_next

Selects from a supplied playlist using local evidence; does not start playback.

Uprawnienie: `personalization.read`.

| Parametr         | Typ     | Wymagany |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | tak      |
| `min_artist_gap` | integer | nie      |
| `seed`           | integer | nie      |

### split_playlist_balanced

Preview deterministic sequential or round-robin groups. Preview only; no playlists are created.

Uprawnienie: `playlist.read`.

| Parametr                  | Typ                         | Wymagany |
| ------------------------- | --------------------------- | -------- |
| `playlist_id`             | string                      | tak      |
| `parts`                   | integer                     | nie      |
| `max_tracks_per_playlist` | integer                     | nie      |
| `strategy`                | `sequential`, `round_robin` | nie      |
| `dry_run`                 | boolean                     | nie      |
| `output_name_template`    | string                      | nie      |

### verify_playlist_integrity

Read-only verification of playlist readability, count, content and optional snapshot state.

Uprawnienie: `playlist.read`.

| Parametr               | Typ    | Wymagany |
| ---------------------- | ------ | -------- |
| `playlist_id`          | string | tak      |
| `expected_snapshot_id` | string | nie      |
| `operation_plan_id`    | string | nie      |

## Zmiany

### add_tracks_by_search

Resolve every search entry before writing; strict mode blocks all writes if any is ambiguous or unmatched.

Uprawnienie: `playlist.write`.

| Parametr        | Typ            | Wymagany |
| --------------- | -------------- | -------- |
| `playlist_id`   | string         | tak      |
| `tracks`        | list of object | tak      |
| `strict`        | boolean        | nie      |
| `dry_run`       | boolean        | nie      |
| `skip_existing` | boolean        | nie      |

### add_tracks_to_playlist

Add tracks sequentially in chunks of at most 100 using /items.

Uprawnienie: `playlist.write`. Dostępne także w profilu `essential`.

| Parametr                  | Typ            | Wymagany |
| ------------------------- | -------------- | -------- |
| `playlist_id`             | string         | tak      |
| `track_ids`               | list of string | tak      |
| `connection_id`           | string         | nie      |
| `provider`                | string         | nie      |
| `preferred_connection_id` | string         | nie      |

### archive_playlist

Persist an immutable local snapshot/version; no provider mutation.

Uprawnienie: `playlist.write`.

| Parametr      | Typ    | Wymagany |
| ------------- | ------ | -------- |
| `playlist_id` | string | tak      |
| `label`       | string | nie      |

### bulk_add_tracks

Add mixed ID/URI/search track inputs in ordered chunks; supports strict, dry_run and skip_existing.

Uprawnienie: `playlist.write`.

| Parametr        | Typ            | Wymagany |
| --------------- | -------------- | -------- |
| `playlist_id`   | string         | tak      |
| `tracks`        | list of object | tak      |
| `strict`        | boolean        | nie      |
| `dry_run`       | boolean        | nie      |
| `skip_existing` | boolean        | nie      |

### cancel_job

Cancel a durable job without deleting its history.

Uprawnienie: `playlist.write`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `job_id` | integer | tak      |

### clone_playlist

Clone ordered playlist content; dry_run defaults true and never creates a playlist.

Uprawnienie: `playlist.write`.

| Parametr              | Typ     | Wymagany |
| --------------------- | ------- | -------- |
| `playlist_id`         | string  | tak      |
| `new_name`            | string  | nie      |
| `include_description` | boolean | nie      |
| `dry_run`             | boolean | nie      |

### commit_job

Commit a ready durable job once, using its original provider connection. Uncertain outcomes require local operator review.

Uprawnienie: `playlist.write`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `job_id` | integer | tak      |

### create_bulk_job

Persist a bulk track operation for later processing.

Uprawnienie: `playlist.write`.

| Parametr       | Typ                                                                      | Wymagany |
| -------------- | ------------------------------------------------------------------------ | -------- |
| `type`         | `bulk_add_tracks`, `add_tracks_by_search`, `create_playlist_from_tracks` | tak      |
| `payload`      | object                                                                   | nie      |
| `items`        | list of object                                                           | tak      |
| `max_attempts` | integer                                                                  | nie      |

### create_playlist

Create a playlist; collaborative playlists must be private.

Uprawnienie: `playlist.write`. Dostępne także w profilu `essential`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `name`                    | string  | tak      |
| `description`             | string  | nie      |
| `public`                  | boolean | nie      |
| `collaborative`           | boolean | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |

### create_playlist_from_tracks

Resolves all tracks before creation in strict mode, then creates and inserts sequential chunks.

Uprawnienie: `playlist.write`.

| Parametr                  | Typ            | Wymagany |
| ------------------------- | -------------- | -------- |
| `name`                    | string         | tak      |
| `description`             | string         | nie      |
| `public`                  | boolean        | nie      |
| `tracks`                  | list of object | tak      |
| `strict`                  | boolean        | nie      |
| `skip_duplicates`         | boolean        | nie      |
| `connection_id`           | string         | nie      |
| `provider`                | string         | nie      |
| `preferred_connection_id` | string         | nie      |

### extend_playlist_to_duration

Resolve a local candidate pool, append only needed tracks, snapshot and verify.

Uprawnienie: `playlist.write`.

| Parametr             | Typ     | Wymagany |
| -------------------- | ------- | -------- |
| `playlist_id`        | string  | tak      |
| `target_duration_ms` | integer | tak      |
| `dry_run`            | boolean | nie      |
| `candidate_limit`    | integer | nie      |
| `min_artist_gap`     | integer | nie      |
| `seed`               | integer | nie      |

### import_playlist

Parse and validate provider-neutral playlist data. This operation never writes to a provider.

Uprawnienie: `playlist.write`.

| Parametr  | Typ                          | Wymagany |
| --------- | ---------------------------- | -------- |
| `format`  | `json`, `csv`, `m3u8`, `txt` | tak      |
| `content` | string                       | tak      |

### merge_playlists_smart

Merge source playlists without mutating them; dry_run defaults true.

Uprawnienie: `playlist.write`.

| Parametr             | Typ                         | Wymagany |
| -------------------- | --------------------------- | -------- |
| `playlist_ids`       | list of string              | tak      |
| `target_playlist_id` | string                      | nie      |
| `new_playlist_name`  | string                      | nie      |
| `dry_run`            | boolean                     | nie      |
| `deduplicate`        | `none`, `exact`, `semantic` | nie      |
| `balance_artists`    | boolean                     | nie      |
| `seed`               | integer                     | nie      |

### next_track

Control Spotify playback.

Uprawnienie: `playback.control`.

| Parametr    | Typ    | Wymagany |
| ----------- | ------ | -------- |
| `device_id` | string | nie      |

### pause

Pause Spotify playback; verifies the resulting state after a 403 restriction response.

Uprawnienie: `playback.control`. Dostępne także w profilu `essential`.

| Parametr    | Typ    | Wymagany |
| ----------- | ------ | -------- |
| `device_id` | string | nie      |

### play

Start or resume playback; context_uri and uris are mutually exclusive. Verifies the resulting state after a 403 restriction response.

Uprawnienie: `playback.control`. Dostępne także w profilu `essential`.

| Parametr      | Typ            | Wymagany |
| ------------- | -------------- | -------- |
| `device_id`   | string         | nie      |
| `context_uri` | string         | nie      |
| `uris`        | list of string | nie      |
| `offset`      | object         | nie      |
| `position_ms` | integer        | nie      |

### play_playlist_chapter

Start Spotify playback at a chapter offset; playback may continue after the chapter ends.

Uprawnienie: `playback.control`.

| Parametr         | Typ     | Wymagany |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | tak      |
| `chapter_set_id` | string  | tak      |
| `chapter_number` | integer | tak      |
| `device_id`      | string  | nie      |

### playlist_recipe

Create, read, list, update or delete a persistent versioned playlist recipe.

Uprawnienie: `playlist.write`.

| Parametr      | Typ                                         | Wymagany |
| ------------- | ------------------------------------------- | -------- |
| `action`      | `create`, `get`, `list`, `update`, `delete` | tak      |
| `recipe_id`   | string                                      | nie      |
| `name`        | string                                      | nie      |
| `description` | string                                      | nie      |
| `rules`       | list of object                              | nie      |
| `operations`  | object                                      | nie      |

### previous_track

Control Spotify playback.

Uprawnienie: `playback.control`.

| Parametr    | Typ    | Wymagany |
| ----------- | ------ | -------- |
| `device_id` | string | nie      |

### remember_track

Verify a known Spotify track ID, URI, or public URL and save its safe alias.

Uprawnienie: `library.write`.

| Parametr        | Typ    | Wymagany |
| --------------- | ------ | -------- |
| `track_id`      | string | tak      |
| `title`         | string | tak      |
| `artist`        | string | tak      |
| `album`         | string | nie      |
| `provider`      | string | nie      |
| `connection_id` | string | nie      |

### reorder_playlist_tracks

Reorder with current PUT /items payload.

Uprawnienie: `playlist.write`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | tak      |
| `range_start`             | integer | tak      |
| `insert_before`           | integer | tak      |
| `range_length`            | integer | nie      |
| `snapshot_id`             | string  | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |

### resume_job

Make a durable job eligible for processing.

Uprawnienie: `playlist.write`.

| Parametr | Typ     | Wymagany |
| -------- | ------- | -------- |
| `job_id` | integer | tak      |

### resume_playlist_chapter

Resume a previously started chapter from its first saved position.

Uprawnienie: `playback.control`.

| Parametr         | Typ     | Wymagany |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | tak      |
| `chapter_set_id` | string  | tak      |
| `chapter_number` | integer | tak      |
| `device_id`      | string  | nie      |

### save_tracks

Save or remove tracks using current /me/library endpoint in chunks of 40.

Uprawnienie: `library.write`.

| Parametr    | Typ            | Wymagany |
| ----------- | -------------- | -------- |
| `track_ids` | list of string | tak      |

### seek

Seek to a non-negative position.

Uprawnienie: `playback.control`.

| Parametr      | Typ     | Wymagany |
| ------------- | ------- | -------- |
| `position_ms` | integer | tak      |
| `device_id`   | string  | nie      |

### set_volume

Set volume from 0 to 100.

Uprawnienie: `playback.control`.

| Parametr         | Typ     | Wymagany |
| ---------------- | ------- | -------- |
| `volume_percent` | integer | tak      |
| `device_id`      | string  | nie      |

### snapshot_playlist

Persist an ordered playlist snapshot; requires the state database.

Uprawnienie: `playlist.write`.

| Parametr      | Typ    | Wymagany |
| ------------- | ------ | -------- |
| `playlist_id` | string | tak      |
| `reason`      | string | nie      |

### transfer_playback

Transfer playback to a Spotify Connect device.

Uprawnienie: `playback.control`.

| Parametr    | Typ     | Wymagany |
| ----------- | ------- | -------- |
| `device_id` | string  | tak      |
| `play`      | boolean | nie      |

### update_playlist_details

Update playlist metadata; collaborative playlists must be private.

Uprawnienie: `playlist.write`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | tak      |
| `name`                    | string  | nie      |
| `description`             | string  | nie      |
| `public`                  | boolean | nie      |
| `collaborative`           | boolean | nie      |
| `connection_id`           | string  | nie      |
| `provider`                | string  | nie      |
| `preferred_connection_id` | string  | nie      |

## Usuwanie i przestawianie

### apply_playlist_recipe

Apply a persistent recipe; dry_run defaults true, execution creates one safety snapshot.

Uprawnienie: `playlist.destructive`.

| Parametr      | Typ     | Wymagany |
| ------------- | ------- | -------- |
| `playlist_id` | string  | tak      |
| `recipe_id`   | string  | tak      |
| `dry_run`     | boolean | nie      |
| `seed`        | integer | nie      |

### avoid_recently_played

Uses only locally observed history; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr         | Typ                                     | Wymagany |
| ---------------- | --------------------------------------- | -------- |
| `playlist_id`    | string                                  | tak      |
| `lookback_hours` | number                                  | nie      |
| `lookback_days`  | number                                  | nie      |
| `behavior`       | `remove`, `move_to_end`, `deprioritize` | tak      |
| `dry_run`        | boolean                                 | nie      |

### balance_artists

Reorder without removing tracks; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr         | Typ                            | Wymagany |
| ---------------- | ------------------------------ | -------- |
| `playlist_id`    | string                         | tak      |
| `dry_run`        | boolean                        | nie      |
| `min_artist_gap` | integer                        | nie      |
| `strategy`       | `even`, `preserve_rough_order` | nie      |

### deduplicate_playlist

Fetches all items, preserves first occurrence and order, and refuses lossless reconstruction when unsupported items exist.

Uprawnienie: `playlist.destructive`.

| Parametr      | Typ     | Wymagany |
| ------------- | ------- | -------- |
| `playlist_id` | string  | tak      |
| `dry_run`     | boolean | nie      |

### execute_playlist_transfer

Execute a previously validated transfer plan against the explicitly selected destination. Requires confirmation and verifies the resulting playlist.

Uprawnienie: `transfer.execute`.

| Parametr                  | Typ     | Wymagany |
| ------------------------- | ------- | -------- |
| `transfer_plan`           | object  | tak      |
| `destination_playlist_id` | string  | tak      |
| `confirm`                 | boolean | tak      |
| `resumed`                 | boolean | nie      |

### filter_playlist

Filter by typed deterministic predicates; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr      | Typ                                | Wymagany |
| ------------- | ---------------------------------- | -------- |
| `playlist_id` | string                             | tak      |
| `filters`     | list of object                     | tak      |
| `mode`        | `keep_matching`, `remove_matching` | tak      |
| `dry_run`     | boolean                            | nie      |

### limit_artist_share

Plan or execute deterministic artist-share removals; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr                | Typ                                                               | Wymagany |
| ----------------------- | ----------------------------------------------------------------- | -------- |
| `playlist_id`           | string                                                            | tak      |
| `dry_run`               | boolean                                                           | nie      |
| `max_share`             | number                                                            | nie      |
| `max_tracks_per_artist` | integer                                                           | nie      |
| `selection_strategy`    | `keep_earliest`, `spread_across_playlist`, `prefer_unique_albums` | nie      |

### move_artist_tracks

Move selected artist tracks to the beginning of the same playlist; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr      | Typ     | Wymagany |
| ------------- | ------- | -------- |
| `playlist_id` | string  | tak      |
| `artist_id`   | string  | nie      |
| `artist_name` | string  | nie      |
| `dry_run`     | boolean | nie      |

### optimize_playlist

Meta-tool composing deterministic playlist primitives; dry_run defaults true and does not snapshot.

Uprawnienie: `playlist.destructive`.

| Parametr               | Typ     | Wymagany |
| ---------------------- | ------- | -------- |
| `playlist_id`          | string  | tak      |
| `dry_run`              | boolean | nie      |
| `semantic_deduplicate` | boolean | nie      |
| `smart_shuffle`        | boolean | nie      |
| `balance_artists`      | boolean | nie      |
| `max_artist_share`     | number  | nie      |
| `min_artist_gap`       | integer | nie      |
| `min_album_gap`        | integer | nie      |
| `seed`                 | integer | nie      |

### personalize_playlist

Deterministic local personalization combining affinity and artist spacing; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr         | Typ     | Wymagany |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | tak      |
| `dry_run`        | boolean | nie      |
| `min_artist_gap` | integer | nie      |
| `seed`           | integer | nie      |

### playlist_trim_to_duration

Plan or trim a playlist without exceeding the target; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr             | Typ                                                                                      | Wymagany |
| -------------------- | ---------------------------------------------------------------------------------------- | -------- |
| `playlist_id`        | string                                                                                   | tak      |
| `target_duration_ms` | integer                                                                                  | nie      |
| `target_minutes`     | number                                                                                   | nie      |
| `strategy`           | `from_end`, `preserve_artist_balance`, `preserve_unique_artists`, `deterministic_random` | nie      |
| `seed`               | integer                                                                                  | nie      |
| `dry_run`            | boolean                                                                                  | nie      |

### remove_artist_from_playlist

Remove selected artist tracks; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr      | Typ     | Wymagany |
| ------------- | ------- | -------- |
| `playlist_id` | string  | tak      |
| `artist_id`   | string  | nie      |
| `artist_name` | string  | nie      |
| `dry_run`     | boolean | nie      |

### remove_saved_tracks

Save or remove tracks using current /me/library endpoint in chunks of 40.

Uprawnienie: `library.write`.

| Parametr    | Typ            | Wymagany |
| ----------- | -------------- | -------- |
| `track_ids` | list of string | tak      |

### remove_tracks_from_playlist

Remove requested URI occurrences using DELETE /items and return the final snapshot.

Uprawnienie: `playlist.destructive`. Dostępne także w profilu `essential`.

| Parametr                  | Typ            | Wymagany |
| ------------------------- | -------------- | -------- |
| `playlist_id`             | string         | tak      |
| `track_ids`               | list of string | tak      |
| `connection_id`           | string         | nie      |
| `provider`                | string         | nie      |
| `preferred_connection_id` | string         | nie      |

### replace_playlist_tracks

Replace then append ordered chunks, max 100 per request; rolls back after later chunk failure.

Uprawnienie: `playlist.destructive`.

| Parametr                  | Typ            | Wymagany |
| ------------------------- | -------------- | -------- |
| `playlist_id`             | string         | tak      |
| `track_ids`               | list of string | tak      |
| `connection_id`           | string         | nie      |
| `provider`                | string         | nie      |
| `preferred_connection_id` | string         | nie      |

### restore_playlist_snapshot

Restore exact ordered content from a durable snapshot; creates a PRE-RESTORE safety snapshot.

Uprawnienie: `playlist.destructive`.

| Parametr        | Typ     | Wymagany |
| --------------- | ------- | -------- |
| `snapshot_id`   | string  | tak      |
| `dry_run`       | boolean | nie      |
| `connection_id` | string  | nie      |
| `provider`      | string  | nie      |

### semantic_deduplicate_playlist

Conservative deterministic deduplication. dry_run defaults true; execution snapshots and verifies.

Uprawnienie: `playlist.destructive`.

| Parametr                | Typ     | Wymagany |
| ----------------------- | ------- | -------- |
| `playlist_id`           | string  | tak      |
| `dry_run`               | boolean | nie      |
| `prefer_original`       | boolean | nie      |
| `remove_remasters`      | boolean | nie      |
| `remove_live`           | boolean | nie      |
| `remove_remixes`        | boolean | nie      |
| `remove_sped_up`        | boolean | nie      |
| `remove_slowed`         | boolean | nie      |
| `duration_tolerance_ms` | integer | nie      |

### smart_insert_tracks

Insert tracks at deterministic distributed positions; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr         | Typ            | Wymagany |
| ---------------- | -------------- | -------- |
| `playlist_id`    | string         | tak      |
| `dry_run`        | boolean        | nie      |
| `track_ids`      | list of string | tak      |
| `min_artist_gap` | integer        | nie      |
| `min_album_gap`  | integer        | nie      |
| `seed`           | integer        | nie      |

### smart_shuffle_playlist

Deterministic seeded spacing layout; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr           | Typ     | Wymagany |
| ------------------ | ------- | -------- |
| `playlist_id`      | string  | tak      |
| `dry_run`          | boolean | nie      |
| `min_artist_gap`   | integer | nie      |
| `min_album_gap`    | integer | nie      |
| `seed`             | integer | nie      |
| `preserve_first_n` | integer | nie      |
| `preserve_last_n`  | integer | nie      |

### sort_by_personal_affinity

Plan or reorder using local evidence only; dry_run defaults true and snapshots on execution.

Uprawnienie: `playlist.destructive`.

| Parametr                  | Typ                             | Wymagany |
| ------------------------- | ------------------------------- | -------- |
| `playlist_id`             | string                          | tak      |
| `direction`               | `highest_first`, `lowest_first` | nie      |
| `dry_run`                 | boolean                         | nie      |
| `preserve_artist_spacing` | boolean                         | nie      |
| `min_artist_gap`          | integer                         | nie      |

### sync_playlist_transfer

Apply an explicitly confirmed provider-neutral sync policy. Destructive cross-provider conflicts fail closed.

Uprawnienie: `transfer.execute`.

| Parametr                  | Typ                                                         | Wymagany |
| ------------------------- | ----------------------------------------------------------- | -------- |
| `transfer_plan`           | object                                                      | tak      |
| `destination_playlist_id` | string                                                      | tak      |
| `policy`                  | `mirror`, `append_missing`, `remove_extra`, `two_way_union` | tak      |
| `confirm`                 | boolean                                                     | tak      |

### sync_playlists

Plan or apply deterministic playlist synchronization; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr             | Typ                                                         | Wymagany |
| -------------------- | ----------------------------------------------------------- | -------- |
| `source_playlist_id` | string                                                      | tak      |
| `target_playlist_id` | string                                                      | tak      |
| `mode`               | `mirror`, `append_missing`, `remove_extra`, `two_way_union` | tak      |
| `dry_run`            | boolean                                                     | nie      |

### undo_last_playlist_change

Restore the latest completed JamRelay-managed reversible operation only; dry_run defaults true.

Uprawnienie: `playlist.destructive`.

| Parametr        | Typ     | Wymagany |
| --------------- | ------- | -------- |
| `playlist_id`   | string  | tak      |
| `dry_run`       | boolean | nie      |
| `connection_id` | string  | nie      |
| `provider`      | string  | nie      |
