# JamRelay 2.1.0 roadmap

One release. Nothing below ships separately. Tick an item only when it is implemented and tested.

## Decisions

- 96 tools become 43. One operation engine serves every playlist change.
- `preview` stores a plan with the exact resulting order; `apply_plan` writes that plan or refuses.
- Writes are incremental (delete, move, insert) where the provider allows it, so `added_at` survives.
- Results are returned once, as compact JSON text. Tool inputs reject unknown parameters.
- Old tool names answer with `TOOL_REPLACED` and the new call. Old allowlists map to new tools only when they covered everything the new tool does.
- Listening data is observed, never invented. Skips are not available from Spotify and are never claimed.
- Not available to a Personal tier app, therefore not offered: recommendations, audio features, related artists, artist top tracks, popularity.

## Work

- [x] Migration 0015: taste signals, sync checkpoints, preferences, plans, catalog cache
- [x] Spotify adapter: albums, discography, batch lookups, queue, shuffle, repeat, library by URI, history cursors, covers
- [x] Version parsing, recording identity, track matching
- [x] History ingestion and taste sync in the background
- [x] Explainable scoring and preferences
- [x] Playlist operation engine, constraints and diagnostics
- [x] Playlist builder with sources and presets
- [x] Plans, incremental writes, versions, restore, interruption recovery
- [x] New MCP tools, profiles, legacy names
- [x] Jobs commit themselves when nothing needs a decision
- [x] Remove replaced code
- [x] CLI status and doctor report history sync
- [x] Tests, upgrade of a copy of production data, live checks
- [x] Documentation in EN, PL, DE, ES, FR
- [x] Release and deployment: see the v2.1.0 release
