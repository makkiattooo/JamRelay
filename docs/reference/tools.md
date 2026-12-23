# MCP tools

Every tool the server can offer. A client only sees the tools its profile and permissions allow. Tools that change data default to a preview where `dry_run` exists.

## Read

### build_session_queue

Read-only deterministic queue plan from a playlist; never writes Spotify queue.

Permission: `personalization.read`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | yes      |
| `max_tracks`              | integer | no       |
| `target_duration_minutes` | number  | no       |
| `min_artist_gap`          | integer | no       |
| `seed`                    | integer | no       |

### chapterize_playlist

Analyze the existing playlist order into deterministic narrative chapters. Read-only for Spotify.

Permission: `playlist.read`.

| Parameter                | Type                                            | Required |
| ------------------------ | ----------------------------------------------- | -------- |
| `playlist_id`            | string                                          | yes      |
| `style`                  | `narrative`, `balanced`, `energy`, `album_like` | no       |
| `target_chapter_minutes` | integer                                         | no       |
| `min_chapter_minutes`    | integer                                         | no       |
| `max_chapter_minutes`    | integer                                         | no       |
| `chapter_count`          | integer                                         | no       |
| `regenerate_titles`      | boolean                                         | no       |
| `save`                   | boolean                                         | no       |

### check_saved_tracks

Return an exact input-to-saved mapping using current /me/library/contains.

Permission: `library.read`.

| Parameter                 | Type           | Required |
| ------------------------- | -------------- | -------- |
| `track_ids`               | list of string | yes      |
| `connection_id`           | string         | no       |
| `provider`                | string         | no       |
| `preferred_connection_id` | string         | no       |
| `read_fallback`           | boolean        | no       |

### compare_playlists

Read-only efficient URI, artist, album and duration comparison.

Permission: `personalization.read`.

| Parameter       | Type   | Required |
| --------------- | ------ | -------- |
| `playlist_id_a` | string | yes      |
| `playlist_id_b` | string | yes      |

### dry_run_playlist_operation

Read-only planner for supported smart playlist operations; performs zero Spotify writes.

Permission: `playlist.read`.

| Parameter          | Type                                                                                                         | Required |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | -------- |
| `playlist_id`      | string                                                                                                       | yes      |
| `operation`        | `semantic_deduplicate`, `smart_shuffle`, `balance_artists`, `limit_artist_share`, `smart_insert`, `optimize` | yes      |
| `max_artist_share` | number                                                                                                       | no       |
| `min_artist_gap`   | integer                                                                                                      | no       |
| `min_album_gap`    | integer                                                                                                      | no       |
| `seed`             | integer                                                                                                      | no       |

### estimate_operation_cost

Read-only conservative Spotify API request estimate; no financial pricing.

Permission: `playlist.read`.

| Parameter     | Type    | Required |
| ------------- | ------- | -------- |
| `playlist_id` | string  | no       |
| `operation`   | string  | yes      |
| `track_count` | integer | no       |

### export_playlist

Export provider-neutral canonical playlist data without credentials or provider calls.

Permission: `playlist.read`.

| Parameter  | Type                         | Required |
| ---------- | ---------------------------- | -------- |
| `format`   | `json`, `csv`, `m3u8`, `txt` | yes      |
| `playlist` | object                       | yes      |

### find_playlist_by_name

Find all current-user playlists matching a normalized name across all pages.

Permission: `playlist.read`.

| Parameter | Type   | Required |
| --------- | ------ | -------- |
| `name`    | string | yes      |

### find_track_exact

Resolve a track by deterministic title/artist/album/year scoring; returns matched, ambiguous, or unmatched.

Permission: `library.read`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `title`   | string  | yes      |
| `artist`  | string  | yes      |
| `album`   | string  | no       |
| `year`    | integer | no       |

### get_artist

Get a provider artist by ID, URI, or URL.

Permission: `catalog.read`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `artist_id`               | string  | yes      |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_capabilities

Describe supported provider operations and explain unavailable capabilities.

Permission: `diagnostics.read`. Also in the `essential` profile.

| Parameter       | Type   | Required |
| --------------- | ------ | -------- |
| `provider`      | string | no       |
| `connection_id` | string | no       |

### get_connections

List compact provider connection summaries without credentials.

Permission: `diagnostics.read`. Also in the `essential` profile.

No parameters.

### get_currently_playing

Get the currently playing track or episode; 204 is returned as inactive playback.

Permission: `playback.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_devices

List Spotify Connect devices.

Permission: `playback.read`.

No parameters.

### get_job_status

Inspect a durable bulk job with bounded item pagination.

Permission: `playlist.read`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `job_id`  | integer | yes      |
| `offset`  | integer | no       |
| `limit`   | integer | no       |

### get_my_playlists

List compact playlists; all=true fetches all pages up to the server safety cap.

Permission: `playlist.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `limit`                   | integer | no       |
| `offset`                  | integer | no       |
| `all`                     | boolean | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_playback_state

Get playback state and normalize either a track or episode item.

Permission: `playback.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_playlist

Get playlist metadata.

Permission: `playlist.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | yes      |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_playlist_chapters

Read the latest saved chapter set and report whether the playlist order has changed.

Permission: `playlist.read`.

| Parameter        | Type   | Required |
| ---------------- | ------ | -------- |
| `playlist_id`    | string | no       |
| `chapter_set_id` | string | no       |

### get_playlist_stats

Fetches all playlist items and computes local aggregates.

Permission: `playlist.read`.

| Parameter     | Type   | Required |
| ------------- | ------ | -------- |
| `playlist_id` | string | yes      |

### get_playlist_tracks

Read normalized playlist items using current /items; maximum page size is 50.

Permission: `playlist.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | yes      |
| `limit`                   | integer | no       |
| `offset`                  | integer | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_rate_limit_status

Inspect persisted provider rate-limit scopes.

Permission: `diagnostics.read`.

| Parameter       | Type   | Required |
| --------------- | ------ | -------- |
| `provider`      | string | no       |
| `scope`         | string | no       |
| `connection_id` | string | no       |

### get_recent_api_errors

Inspect bounded, normalized API error history.

Permission: `diagnostics.read`.

| Parameter         | Type    | Required |
| ----------------- | ------- | -------- |
| `limit`           | integer | no       |
| `provider`        | string  | no       |
| `status_code`     | integer | no       |
| `unresolved_only` | boolean | no       |
| `connection_id`   | string  | no       |

### get_recently_played

Read recent history; before and after cannot be combined.

Permission: `library.read`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `limit`                   | integer | no       |
| `before`                  | integer | no       |
| `after`                   | integer | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_saved_tracks

Read saved tracks with pagination.

Permission: `library.read`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `limit`                   | integer | no       |
| `offset`                  | integer | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### get_server_info

JamRelay version, supported MCP revisions, active tool profile and this client's capabilities.

Permission: `diagnostics.read`. Also in the `essential` profile.

No parameters.

### get_state_diagnostics

Return authenticated, bounded State DB health counters.

Permission: `diagnostics.read`.

| Parameter       | Type   | Required |
| --------------- | ------ | -------- |
| `provider`      | string | no       |
| `connection_id` | string | no       |

### get_top_artists

Read personalized top Spotify items; Spotify maximum is 50.

Permission: `library.read`.

| Parameter                 | Type                                     | Required |
| ------------------------- | ---------------------------------------- | -------- |
| `time_range`              | `short_term`, `medium_term`, `long_term` | no       |
| `limit`                   | integer                                  | no       |
| `offset`                  | integer                                  | no       |
| `connection_id`           | string                                   | no       |
| `provider`                | string                                   | no       |
| `preferred_connection_id` | string                                   | no       |
| `read_fallback`           | boolean                                  | no       |

### get_top_tracks

Read personalized top Spotify items; Spotify maximum is 50.

Permission: `library.read`.

| Parameter                 | Type                                     | Required |
| ------------------------- | ---------------------------------------- | -------- |
| `time_range`              | `short_term`, `medium_term`, `long_term` | no       |
| `limit`                   | integer                                  | no       |
| `offset`                  | integer                                  | no       |
| `connection_id`           | string                                   | no       |
| `provider`                | string                                   | no       |
| `preferred_connection_id` | string                                   | no       |
| `read_fallback`           | boolean                                  | no       |

### get_track

Get a provider track by ID, URI, or URL.

Permission: `catalog.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `track_id`                | string  | yes      |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### list_jobs

List bounded durable job summaries.

Permission: `playlist.read`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `offset`  | integer | no       |
| `limit`   | integer | no       |

### plan_playlist_transfer

Create an explainable cross-provider transfer plan. Dry-run only; performs zero destination writes.

Permission: `transfer.plan`.

| Parameter                   | Type    | Required |
| --------------------------- | ------- | -------- |
| `source_connection_id`      | string  | yes      |
| `source_playlist_id`        | string  | yes      |
| `destination_connection_id` | string  | yes      |
| `destination_provider`      | string  | no       |
| `start_position`            | integer | no       |
| `max_tracks`                | integer | no       |

### playlist_diff

Read-only linear diff between a playlist and a durable snapshot.

Permission: `playlist.read`.

| Parameter     | Type   | Required |
| ------------- | ------ | -------- |
| `playlist_id` | string | yes      |
| `snapshot_id` | string | yes      |

### playlist_health_report

Read-only deterministic playlist health analysis; never mutates a provider.

Permission: `playlist.read`.

| Parameter     | Type   | Required |
| ------------- | ------ | -------- |
| `playlist_id` | string | yes      |

### playlist_rules_engine

Read-only deterministic rule evaluation; never mutates Spotify.

Permission: `playlist.read`.

| Parameter     | Type           | Required |
| ------------- | -------------- | -------- |
| `playlist_id` | string         | yes      |
| `rules`       | list of object | yes      |
| `dry_run`     | boolean        | no       |

### preview_playlist_import

Parse and validate provider-neutral playlist data. This operation never writes to a provider.

Permission: `playlist.read`.

| Parameter | Type                         | Required |
| --------- | ---------------------------- | -------- |
| `format`  | `json`, `csv`, `m3u8`, `txt` | yes      |
| `content` | string                       | yes      |

### rank_playlist_tracks

Read-only explainable local affinity/freshness ranking; no Spotify popularity fallback.

Permission: `personalization.read`.

| Parameter      | Type                                                       | Required |
| -------------- | ---------------------------------------------------------- | -------- |
| `playlist_id`  | string                                                     | yes      |
| `ranking_mode` | `affinity`, `freshness`, `rediscovery`, `recent_frequency` | no       |

### search_albums

Search the selected provider catalog with current pagination.

Permission: `catalog.read`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `query`                   | string  | yes      |
| `limit`                   | integer | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### search_artists

Search the selected provider catalog with current pagination.

Permission: `catalog.read`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `query`                   | string  | yes      |
| `limit`                   | integer | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### search_tracks

Search the selected provider catalog with current pagination.

Permission: `catalog.read`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `query`                   | string  | yes      |
| `limit`                   | integer | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |
| `read_fallback`           | boolean | no       |

### session_history

Read locally observed playback history with provenance; does not claim complete Spotify history.

Permission: `personalization.read`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `since`   | integer | no       |
| `until`   | integer | no       |
| `limit`   | integer | no       |
| `artist`  | string  | no       |
| `track`   | string  | no       |
| `source`  | string  | no       |

### smart_next

Selects from a supplied playlist using local evidence; does not start playback.

Permission: `personalization.read`.

| Parameter        | Type    | Required |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | yes      |
| `min_artist_gap` | integer | no       |
| `seed`           | integer | no       |

### split_playlist_balanced

Preview deterministic sequential or round-robin groups. Preview only; no playlists are created.

Permission: `playlist.read`.

| Parameter                 | Type                        | Required |
| ------------------------- | --------------------------- | -------- |
| `playlist_id`             | string                      | yes      |
| `parts`                   | integer                     | no       |
| `max_tracks_per_playlist` | integer                     | no       |
| `strategy`                | `sequential`, `round_robin` | no       |
| `dry_run`                 | boolean                     | no       |
| `output_name_template`    | string                      | no       |

### verify_playlist_integrity

Read-only verification of playlist readability, count, content and optional snapshot state.

Permission: `playlist.read`.

| Parameter              | Type   | Required |
| ---------------------- | ------ | -------- |
| `playlist_id`          | string | yes      |
| `expected_snapshot_id` | string | no       |
| `operation_plan_id`    | string | no       |

## Change

### add_tracks_by_search

Resolve every search entry before writing; strict mode blocks all writes if any is ambiguous or unmatched.

Permission: `playlist.write`.

| Parameter       | Type           | Required |
| --------------- | -------------- | -------- |
| `playlist_id`   | string         | yes      |
| `tracks`        | list of object | yes      |
| `strict`        | boolean        | no       |
| `dry_run`       | boolean        | no       |
| `skip_existing` | boolean        | no       |

### add_tracks_to_playlist

Add tracks sequentially in chunks of at most 100 using /items.

Permission: `playlist.write`. Also in the `essential` profile.

| Parameter                 | Type           | Required |
| ------------------------- | -------------- | -------- |
| `playlist_id`             | string         | yes      |
| `track_ids`               | list of string | yes      |
| `connection_id`           | string         | no       |
| `provider`                | string         | no       |
| `preferred_connection_id` | string         | no       |

### archive_playlist

Persist an immutable local snapshot/version; no provider mutation.

Permission: `playlist.write`.

| Parameter     | Type   | Required |
| ------------- | ------ | -------- |
| `playlist_id` | string | yes      |
| `label`       | string | no       |

### bulk_add_tracks

Add mixed ID/URI/search track inputs in ordered chunks; supports strict, dry_run and skip_existing.

Permission: `playlist.write`.

| Parameter       | Type           | Required |
| --------------- | -------------- | -------- |
| `playlist_id`   | string         | yes      |
| `tracks`        | list of object | yes      |
| `strict`        | boolean        | no       |
| `dry_run`       | boolean        | no       |
| `skip_existing` | boolean        | no       |

### cancel_job

Cancel a durable job without deleting its history.

Permission: `playlist.write`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `job_id`  | integer | yes      |

### clone_playlist

Clone ordered playlist content; dry_run defaults true and never creates a playlist.

Permission: `playlist.write`.

| Parameter             | Type    | Required |
| --------------------- | ------- | -------- |
| `playlist_id`         | string  | yes      |
| `new_name`            | string  | no       |
| `include_description` | boolean | no       |
| `dry_run`             | boolean | no       |

### commit_job

Commit a ready durable job once, using its original provider connection. Uncertain outcomes require local operator review.

Permission: `playlist.write`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `job_id`  | integer | yes      |

### create_bulk_job

Persist a bulk track operation for later processing.

Permission: `playlist.write`.

| Parameter      | Type                                                                     | Required |
| -------------- | ------------------------------------------------------------------------ | -------- |
| `type`         | `bulk_add_tracks`, `add_tracks_by_search`, `create_playlist_from_tracks` | yes      |
| `payload`      | object                                                                   | no       |
| `items`        | list of object                                                           | yes      |
| `max_attempts` | integer                                                                  | no       |

### create_playlist

Create a playlist; collaborative playlists must be private.

Permission: `playlist.write`. Also in the `essential` profile.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `name`                    | string  | yes      |
| `description`             | string  | no       |
| `public`                  | boolean | no       |
| `collaborative`           | boolean | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |

### create_playlist_from_tracks

Resolves all tracks before creation in strict mode, then creates and inserts sequential chunks.

Permission: `playlist.write`.

| Parameter                 | Type           | Required |
| ------------------------- | -------------- | -------- |
| `name`                    | string         | yes      |
| `description`             | string         | no       |
| `public`                  | boolean        | no       |
| `tracks`                  | list of object | yes      |
| `strict`                  | boolean        | no       |
| `skip_duplicates`         | boolean        | no       |
| `connection_id`           | string         | no       |
| `provider`                | string         | no       |
| `preferred_connection_id` | string         | no       |

### extend_playlist_to_duration

Resolve a local candidate pool, append only needed tracks, snapshot and verify.

Permission: `playlist.write`.

| Parameter            | Type    | Required |
| -------------------- | ------- | -------- |
| `playlist_id`        | string  | yes      |
| `target_duration_ms` | integer | yes      |
| `dry_run`            | boolean | no       |
| `candidate_limit`    | integer | no       |
| `min_artist_gap`     | integer | no       |
| `seed`               | integer | no       |

### import_playlist

Parse and validate provider-neutral playlist data. This operation never writes to a provider.

Permission: `playlist.write`.

| Parameter | Type                         | Required |
| --------- | ---------------------------- | -------- |
| `format`  | `json`, `csv`, `m3u8`, `txt` | yes      |
| `content` | string                       | yes      |

### merge_playlists_smart

Merge source playlists without mutating them; dry_run defaults true.

Permission: `playlist.write`.

| Parameter            | Type                        | Required |
| -------------------- | --------------------------- | -------- |
| `playlist_ids`       | list of string              | yes      |
| `target_playlist_id` | string                      | no       |
| `new_playlist_name`  | string                      | no       |
| `dry_run`            | boolean                     | no       |
| `deduplicate`        | `none`, `exact`, `semantic` | no       |
| `balance_artists`    | boolean                     | no       |
| `seed`               | integer                     | no       |

### next_track

Control Spotify playback.

Permission: `playback.control`.

| Parameter   | Type   | Required |
| ----------- | ------ | -------- |
| `device_id` | string | no       |

### pause

Pause Spotify playback; verifies the resulting state after a 403 restriction response.

Permission: `playback.control`. Also in the `essential` profile.

| Parameter   | Type   | Required |
| ----------- | ------ | -------- |
| `device_id` | string | no       |

### play

Start or resume playback; context_uri and uris are mutually exclusive. Verifies the resulting state after a 403 restriction response.

Permission: `playback.control`. Also in the `essential` profile.

| Parameter     | Type           | Required |
| ------------- | -------------- | -------- |
| `device_id`   | string         | no       |
| `context_uri` | string         | no       |
| `uris`        | list of string | no       |
| `offset`      | object         | no       |
| `position_ms` | integer        | no       |

### play_playlist_chapter

Start Spotify playback at a chapter offset; playback may continue after the chapter ends.

Permission: `playback.control`.

| Parameter        | Type    | Required |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | yes      |
| `chapter_set_id` | string  | yes      |
| `chapter_number` | integer | yes      |
| `device_id`      | string  | no       |

### playlist_recipe

Create, read, list, update or delete a persistent versioned playlist recipe.

Permission: `playlist.write`.

| Parameter     | Type                                        | Required |
| ------------- | ------------------------------------------- | -------- |
| `action`      | `create`, `get`, `list`, `update`, `delete` | yes      |
| `recipe_id`   | string                                      | no       |
| `name`        | string                                      | no       |
| `description` | string                                      | no       |
| `rules`       | list of object                              | no       |
| `operations`  | object                                      | no       |

### previous_track

Control Spotify playback.

Permission: `playback.control`.

| Parameter   | Type   | Required |
| ----------- | ------ | -------- |
| `device_id` | string | no       |

### remember_track

Verify a known Spotify track ID, URI, or public URL and save its safe alias.

Permission: `library.write`.

| Parameter       | Type   | Required |
| --------------- | ------ | -------- |
| `track_id`      | string | yes      |
| `title`         | string | yes      |
| `artist`        | string | yes      |
| `album`         | string | no       |
| `provider`      | string | no       |
| `connection_id` | string | no       |

### reorder_playlist_tracks

Reorder with current PUT /items payload.

Permission: `playlist.write`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | yes      |
| `range_start`             | integer | yes      |
| `insert_before`           | integer | yes      |
| `range_length`            | integer | no       |
| `snapshot_id`             | string  | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |

### resume_job

Make a durable job eligible for processing.

Permission: `playlist.write`.

| Parameter | Type    | Required |
| --------- | ------- | -------- |
| `job_id`  | integer | yes      |

### resume_playlist_chapter

Resume a previously started chapter from its first saved position.

Permission: `playback.control`.

| Parameter        | Type    | Required |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | yes      |
| `chapter_set_id` | string  | yes      |
| `chapter_number` | integer | yes      |
| `device_id`      | string  | no       |

### save_tracks

Save or remove tracks using current /me/library endpoint in chunks of 40.

Permission: `library.write`.

| Parameter   | Type           | Required |
| ----------- | -------------- | -------- |
| `track_ids` | list of string | yes      |

### seek

Seek to a non-negative position.

Permission: `playback.control`.

| Parameter     | Type    | Required |
| ------------- | ------- | -------- |
| `position_ms` | integer | yes      |
| `device_id`   | string  | no       |

### set_volume

Set volume from 0 to 100.

Permission: `playback.control`.

| Parameter        | Type    | Required |
| ---------------- | ------- | -------- |
| `volume_percent` | integer | yes      |
| `device_id`      | string  | no       |

### snapshot_playlist

Persist an ordered playlist snapshot; requires the state database.

Permission: `playlist.write`.

| Parameter     | Type   | Required |
| ------------- | ------ | -------- |
| `playlist_id` | string | yes      |
| `reason`      | string | no       |

### transfer_playback

Transfer playback to a Spotify Connect device.

Permission: `playback.control`.

| Parameter   | Type    | Required |
| ----------- | ------- | -------- |
| `device_id` | string  | yes      |
| `play`      | boolean | no       |

### update_playlist_details

Update playlist metadata; collaborative playlists must be private.

Permission: `playlist.write`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `playlist_id`             | string  | yes      |
| `name`                    | string  | no       |
| `description`             | string  | no       |
| `public`                  | boolean | no       |
| `collaborative`           | boolean | no       |
| `connection_id`           | string  | no       |
| `provider`                | string  | no       |
| `preferred_connection_id` | string  | no       |

## Remove or reorder

### apply_playlist_recipe

Apply a persistent recipe; dry_run defaults true, execution creates one safety snapshot.

Permission: `playlist.destructive`.

| Parameter     | Type    | Required |
| ------------- | ------- | -------- |
| `playlist_id` | string  | yes      |
| `recipe_id`   | string  | yes      |
| `dry_run`     | boolean | no       |
| `seed`        | integer | no       |

### avoid_recently_played

Uses only locally observed history; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter        | Type                                    | Required |
| ---------------- | --------------------------------------- | -------- |
| `playlist_id`    | string                                  | yes      |
| `lookback_hours` | number                                  | no       |
| `lookback_days`  | number                                  | no       |
| `behavior`       | `remove`, `move_to_end`, `deprioritize` | yes      |
| `dry_run`        | boolean                                 | no       |

### balance_artists

Reorder without removing tracks; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter        | Type                           | Required |
| ---------------- | ------------------------------ | -------- |
| `playlist_id`    | string                         | yes      |
| `dry_run`        | boolean                        | no       |
| `min_artist_gap` | integer                        | no       |
| `strategy`       | `even`, `preserve_rough_order` | no       |

### deduplicate_playlist

Fetches all items, preserves first occurrence and order, and refuses lossless reconstruction when unsupported items exist.

Permission: `playlist.destructive`.

| Parameter     | Type    | Required |
| ------------- | ------- | -------- |
| `playlist_id` | string  | yes      |
| `dry_run`     | boolean | no       |

### execute_playlist_transfer

Execute a previously validated transfer plan against the explicitly selected destination. Requires confirmation and verifies the resulting playlist.

Permission: `transfer.execute`.

| Parameter                 | Type    | Required |
| ------------------------- | ------- | -------- |
| `transfer_plan`           | object  | yes      |
| `destination_playlist_id` | string  | yes      |
| `confirm`                 | boolean | yes      |
| `resumed`                 | boolean | no       |

### filter_playlist

Filter by typed deterministic predicates; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter     | Type                               | Required |
| ------------- | ---------------------------------- | -------- |
| `playlist_id` | string                             | yes      |
| `filters`     | list of object                     | yes      |
| `mode`        | `keep_matching`, `remove_matching` | yes      |
| `dry_run`     | boolean                            | no       |

### limit_artist_share

Plan or execute deterministic artist-share removals; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter               | Type                                                              | Required |
| ----------------------- | ----------------------------------------------------------------- | -------- |
| `playlist_id`           | string                                                            | yes      |
| `dry_run`               | boolean                                                           | no       |
| `max_share`             | number                                                            | no       |
| `max_tracks_per_artist` | integer                                                           | no       |
| `selection_strategy`    | `keep_earliest`, `spread_across_playlist`, `prefer_unique_albums` | no       |

### move_artist_tracks

Move selected artist tracks to the beginning of the same playlist; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter     | Type    | Required |
| ------------- | ------- | -------- |
| `playlist_id` | string  | yes      |
| `artist_id`   | string  | no       |
| `artist_name` | string  | no       |
| `dry_run`     | boolean | no       |

### optimize_playlist

Meta-tool composing deterministic playlist primitives; dry_run defaults true and does not snapshot.

Permission: `playlist.destructive`.

| Parameter              | Type    | Required |
| ---------------------- | ------- | -------- |
| `playlist_id`          | string  | yes      |
| `dry_run`              | boolean | no       |
| `semantic_deduplicate` | boolean | no       |
| `smart_shuffle`        | boolean | no       |
| `balance_artists`      | boolean | no       |
| `max_artist_share`     | number  | no       |
| `min_artist_gap`       | integer | no       |
| `min_album_gap`        | integer | no       |
| `seed`                 | integer | no       |

### personalize_playlist

Deterministic local personalization combining affinity and artist spacing; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter        | Type    | Required |
| ---------------- | ------- | -------- |
| `playlist_id`    | string  | yes      |
| `dry_run`        | boolean | no       |
| `min_artist_gap` | integer | no       |
| `seed`           | integer | no       |

### playlist_trim_to_duration

Plan or trim a playlist without exceeding the target; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter            | Type                                                                                     | Required |
| -------------------- | ---------------------------------------------------------------------------------------- | -------- |
| `playlist_id`        | string                                                                                   | yes      |
| `target_duration_ms` | integer                                                                                  | no       |
| `target_minutes`     | number                                                                                   | no       |
| `strategy`           | `from_end`, `preserve_artist_balance`, `preserve_unique_artists`, `deterministic_random` | no       |
| `seed`               | integer                                                                                  | no       |
| `dry_run`            | boolean                                                                                  | no       |

### remove_artist_from_playlist

Remove selected artist tracks; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter     | Type    | Required |
| ------------- | ------- | -------- |
| `playlist_id` | string  | yes      |
| `artist_id`   | string  | no       |
| `artist_name` | string  | no       |
| `dry_run`     | boolean | no       |

### remove_saved_tracks

Save or remove tracks using current /me/library endpoint in chunks of 40.

Permission: `library.write`.

| Parameter   | Type           | Required |
| ----------- | -------------- | -------- |
| `track_ids` | list of string | yes      |

### remove_tracks_from_playlist

Remove requested URI occurrences using DELETE /items and return the final snapshot.

Permission: `playlist.destructive`. Also in the `essential` profile.

| Parameter                 | Type           | Required |
| ------------------------- | -------------- | -------- |
| `playlist_id`             | string         | yes      |
| `track_ids`               | list of string | yes      |
| `connection_id`           | string         | no       |
| `provider`                | string         | no       |
| `preferred_connection_id` | string         | no       |

### replace_playlist_tracks

Replace then append ordered chunks, max 100 per request; rolls back after later chunk failure.

Permission: `playlist.destructive`.

| Parameter                 | Type           | Required |
| ------------------------- | -------------- | -------- |
| `playlist_id`             | string         | yes      |
| `track_ids`               | list of string | yes      |
| `connection_id`           | string         | no       |
| `provider`                | string         | no       |
| `preferred_connection_id` | string         | no       |

### restore_playlist_snapshot

Restore exact ordered content from a durable snapshot; creates a PRE-RESTORE safety snapshot.

Permission: `playlist.destructive`.

| Parameter       | Type    | Required |
| --------------- | ------- | -------- |
| `snapshot_id`   | string  | yes      |
| `dry_run`       | boolean | no       |
| `connection_id` | string  | no       |
| `provider`      | string  | no       |

### semantic_deduplicate_playlist

Conservative deterministic deduplication. dry_run defaults true; execution snapshots and verifies.

Permission: `playlist.destructive`.

| Parameter               | Type    | Required |
| ----------------------- | ------- | -------- |
| `playlist_id`           | string  | yes      |
| `dry_run`               | boolean | no       |
| `prefer_original`       | boolean | no       |
| `remove_remasters`      | boolean | no       |
| `remove_live`           | boolean | no       |
| `remove_remixes`        | boolean | no       |
| `remove_sped_up`        | boolean | no       |
| `remove_slowed`         | boolean | no       |
| `duration_tolerance_ms` | integer | no       |

### smart_insert_tracks

Insert tracks at deterministic distributed positions; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter        | Type           | Required |
| ---------------- | -------------- | -------- |
| `playlist_id`    | string         | yes      |
| `dry_run`        | boolean        | no       |
| `track_ids`      | list of string | yes      |
| `min_artist_gap` | integer        | no       |
| `min_album_gap`  | integer        | no       |
| `seed`           | integer        | no       |

### smart_shuffle_playlist

Deterministic seeded spacing layout; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter          | Type    | Required |
| ------------------ | ------- | -------- |
| `playlist_id`      | string  | yes      |
| `dry_run`          | boolean | no       |
| `min_artist_gap`   | integer | no       |
| `min_album_gap`    | integer | no       |
| `seed`             | integer | no       |
| `preserve_first_n` | integer | no       |
| `preserve_last_n`  | integer | no       |

### sort_by_personal_affinity

Plan or reorder using local evidence only; dry_run defaults true and snapshots on execution.

Permission: `playlist.destructive`.

| Parameter                 | Type                            | Required |
| ------------------------- | ------------------------------- | -------- |
| `playlist_id`             | string                          | yes      |
| `direction`               | `highest_first`, `lowest_first` | no       |
| `dry_run`                 | boolean                         | no       |
| `preserve_artist_spacing` | boolean                         | no       |
| `min_artist_gap`          | integer                         | no       |

### sync_playlist_transfer

Apply an explicitly confirmed provider-neutral sync policy. Destructive cross-provider conflicts fail closed.

Permission: `transfer.execute`.

| Parameter                 | Type                                                        | Required |
| ------------------------- | ----------------------------------------------------------- | -------- |
| `transfer_plan`           | object                                                      | yes      |
| `destination_playlist_id` | string                                                      | yes      |
| `policy`                  | `mirror`, `append_missing`, `remove_extra`, `two_way_union` | yes      |
| `confirm`                 | boolean                                                     | yes      |

### sync_playlists

Plan or apply deterministic playlist synchronization; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter            | Type                                                        | Required |
| -------------------- | ----------------------------------------------------------- | -------- |
| `source_playlist_id` | string                                                      | yes      |
| `target_playlist_id` | string                                                      | yes      |
| `mode`               | `mirror`, `append_missing`, `remove_extra`, `two_way_union` | yes      |
| `dry_run`            | boolean                                                     | no       |

### undo_last_playlist_change

Restore the latest completed JamRelay-managed reversible operation only; dry_run defaults true.

Permission: `playlist.destructive`.

| Parameter       | Type    | Required |
| --------------- | ------- | -------- |
| `playlist_id`   | string  | yes      |
| `dry_run`       | boolean | no       |
| `connection_id` | string  | no       |
| `provider`      | string  | no       |
