# JamRelay 2.1.0 roadmap

One release. Nothing below ships separately. Tick an item only when it is implemented and tested.

## Decisions

- 96 tools become about 47. One operation engine serves every playlist change.
- `preview` stores a plan with the exact resulting order; `apply_plan` writes that plan or refuses.
- Writes are incremental (delete, move, insert) where the provider allows it, so `added_at` survives.
- Results are returned once, as compact JSON text. Tool inputs reject unknown parameters.
- Old tool names answer with `TOOL_REPLACED` and the new call. Old allowlists map to new tools only when they covered everything the new tool does.
- Listening data is observed, never invented. Skips are not available from Spotify and are never claimed.
- Not available to a Personal tier app, therefore not offered: recommendations, audio features, related artists, artist top tracks, popularity.

## Work

- [ ] Migration 0015: taste signals, sync checkpoints, preferences, plans, catalog cache
- [ ] Spotify adapter: albums, discography, batch lookups, queue, shuffle, repeat, library by URI, history cursors, covers
- [ ] Version parsing, recording identity, track matching
- [ ] History ingestion and taste sync in the background
- [ ] Explainable scoring and preferences
- [ ] Playlist operation engine, constraints and diagnostics
- [ ] Playlist builder with sources and presets
- [ ] Plans, incremental writes, versions, restore, interruption recovery
- [ ] New MCP tools, profiles, legacy names
- [ ] Jobs commit themselves when nothing needs a decision
- [ ] Remove replaced code
- [ ] CLI status and doctor report history sync
- [ ] Tests, upgrade of a copy of production data, live checks
- [ ] Documentation in EN, PL, DE, ES, FR
- [ ] Release and deployment
