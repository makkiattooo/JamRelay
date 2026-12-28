# Changelog

## 2.5.1 — 2026-12-28

- Resolve legacy name-only artist credits against unambiguous account-scoped artist IDs in analytics, including existing history, collaborations and unique artist counts. Distinct artists with the same name stay separate; no history rewrite or reimport is needed.
- Keep successful internal JSON responses out of the management TUI; display the formatted report once and preserve error output.

## 2.5.0 — 2026-12-28

- One-command installer for Windows, Linux and macOS (`install.ps1`, `install.sh`): finds, updates, repairs and rolls back an existing installation, installs with Docker or Node.js without administrator rights, works offline and verifies signature, size and SHA-256. Uninstallers keep data unless asked twice.
- The npm package contains its dependencies, so the release signature covers everything that is installed.
- `jamrelay update` stops and restarts the background server by itself, checks its health, and updates the directory the program runs from instead of the default npm directory.
- Setup asks for the data folder of a new local installation; the log and process file now follow it. Shell completion for PowerShell, and a fix for Zsh without `compinit`.
- `jamrelay setup` with Docker writes the published port into the container settings, so another port gives correct addresses.
- Listening analytics now report estimated full-track time for API history, measured export time, combined totals and unknown-duration counts separately. Time rankings, CLI and TUI use the available combined time without extra Spotify requests.

## 2.4.0 — 2026-12-28

### Added

- Local listening analytics: flexible date windows, rankings, measured export time, unique items, discoveries, artist collaborations, concentration, daily records, streaks, calendar heatmaps and monthly trends.
- Privacy-preserving, repeatable Spotify extended-history JSON import with preview and explicit overlap reconciliation.
- Analytics and import commands, management TUI, default IANA timezone and documentation in five languages.

### Changed

- Retired constant playback polling; existing telemetry is archived and queryable. No new skip or seek inference is performed.
- History source, import coverage and measured versus nominal time are reported separately.
- Compact MCP tool catalog and account-scoped history indexes.

## 2.3.0 — 2026-12-26

### Added

- `get_audio_features`, `search_by_tempo` and `enrich_playlist`: tempo, key, energy and mood from [ReccoBeats](https://reccobeats.com).
- `get_lyrics`: plain and time-stamped lyrics from [LRCLIB](https://lrclib.net).
- These tools send ISRCs or Spotify IDs to ReccoBeats, and artist, title and duration to LRCLIB. Answers are cached in the state database.

## 2.2.1 — 2026-12-23

### Fixed

- An installation configured by environment variables is recognized by `setup`, `config`, `doctor` and `owner password`, and its settings can be changed while the server runs.
- Connecting a provider no longer copies environment values into the settings file.
- The whole command line speaks the chosen language (English, Polish, German, French, Spanish), including errors, progress, diagnostics, updates and client setup.
- Times, sizes and durations are printed for people; `--json` output is unchanged.
- `doctor` separates critical problems, warnings and information; an optional provider, a missing optional Spotify permission or an older short owner secret no longer marks a working installation as broken.
- The link to authorize Spotify again is shown when the saved credentials are kept.
- `tools list` shows the tools the server really offers when no profile is set, and the setup wizard shows the real default background-read interval.

## 2.2.0 — 2026-12-23

The command line was rebuilt. See the [command reference](https://makkiattooo.github.io/JamRelay/reference/cli).

### Fixed

- Commands no longer run on a temporary screen, which erased their output when they ended.
- Cancelling says that it cancelled and that nothing was saved.
- A server running outside Docker starts again after its settings change instead of just exiting.
- The update checks that the data archive can be read before the new release starts.

### Added

- A `jamrelay` command for Docker hosts (`scripts/install-host-cli.sh`), including a first installation with `jamrelay setup`.
- `start`, `stop`, `restart`, `logs`, `health`, `doctor --fix`, `config show/get/set`, `connections inspect`, `backup inspect/verify`, `restore --dry-run`, `history status`, `cache status`, shell completion and help for every command.
- A setup wizard that recognises existing installations, goes back a step and shows a review before saving.

### Changed

- Operator commands print readable text; scripts need `--json`.

## 2.1.1 — 2026-12-23

### Fixed

- `jamrelay update` and `jamrelay rollback` show the changes before asking, then their progress and result, directly in the terminal. In 2.1.0 this appeared only after the question, on a screen that closed again.

## 2.1.0 — 2026-12-23

The tools were rebuilt: 43 instead of 96, one engine for every playlist change, and personalisation based on listening that is actually recorded. Read the [upgrade guide](https://makkiattooo.github.io/JamRelay/operations/upgrading) and reconnect your assistant after updating.

### Changed

- 96 tools became 43. A call to an old name changes nothing and answers `TOOL_REPLACED` with the new call. The [tool reference](https://makkiattooo.github.io/JamRelay/reference/tools#old-tool-names) lists all of them.
- Playlist changes are planned first (`plan_playlist_edit`, `_build`, `_split`, `_restore`, `_transfer`) and written by `apply_plan`: exactly what was previewed, or nothing if the playlist changed in the meantime. No further confirmation is asked for.
- Writes send only the difference where possible, so "date added" survives.
- Unknown parameters are refused by name instead of being ignored.
- Answers are short by default and given once. The full tool list is 20% smaller, the `essential` one less than half of the 2.0.1 list.
- Long additions finish by themselves unless a title is ambiguous.

### Added

- **Listening history** is read in the background and kept (`JAMRELAY_SYNC_MINUTES`), with possible gaps reported.
- **Taste profile** from history, top lists, library, playlists and stated preferences. Every score names its reasons.
- **Playlist builder** with sources, share of new music, limits, exclusions and presets such as `daily_mix`, `rediscover` and `deep_cuts`.
- **Edits** that combine dedupe, filters, limits, sorting, spacing, moving, trimming, extending and refreshing in a defined order, with unmet wishes reported.
- **Exact matching** with confidence, reasons and alternatives; understands live, remix, remaster and other versions.
- **Discographies** with albums, EPs, singles, compilations, appearances and editions; `check_collection` finds what is missing.
- Saved albums, followed artists, playback queue, shuffle, repeat and playlist covers. Followed artists and covers need Spotify to be connected again.
- Comparison of a playlist with any saved version.
- `jamrelay status` shows commit, running version and recorded history; `doctor` recognises a foreign program on the port.
- Documentation in English, Polish, German, Spanish and French.

### Fixed

- Listening history was never stored, so personal scores were constant and "recently played" filters did nothing.
- `smart_next` always returned the first track.
- Artist and album spacing, keeping first and last tracks, artist share, seeds and duplicate rules were lost or ignored in shuffle, optimise, personalise, insert and balance tools.
- Personalised order was shuffled again after ranking.
- Rules counted repeats wrongly and accepted unknown rule types; recipes only shuffled.
- Imports never wrote anything; comparisons misreported duplicates; resuming a chapter started it from the beginning.
- The requested number of chapters was ignored.
- Artist names containing a comma broke history.
- One refused request no longer causes a series of further ones, and a used-up daily quota of a Spotify app is reported as such.

### Removed

- Internal code for the old tools and the unused deployment script.

## 2.0.1 — 2026-12-23

### Changed

- Spotify is the only supported music service. Settings for SoundCloud, Apple Music and YouTube are ignored; stored data is kept.
- Documentation rebuilt in English and Polish.
- Core read tools declare output schemas.
- Releases are built as drafts by GitHub Actions and signed offline with `npm run release:sign`.

### Security

- The approval page shows the address that will receive access, not only the name the client chose.
- Wrong owner passwords on the approval page are limited to 10 per five minutes, as on the sign-in page.

### Fixed

- A request body that is not JSON now gets a JSON-RPC parse error.
- Refused tool calls return the same error shape as failed ones.
- An image built from a checkout with a strict umask starts again.
- Calling a tool that does not exist says so instead of reporting a missing permission.
- Updated `semver` and the development tools; no known vulnerable dependencies remain.
- `restore` works right after a crash: it waits for the old lock to expire, and says when the server is still running.
- `doctor` no longer reports a migration mismatch on databases created by older releases.
- `status` checks the local server first, not only the public address.
- The command line tests no longer depend on a fixed local port.

### Added

- `npm run release:backup-key` for a passphrase-encrypted copy of the release signing key.

## 2.0.0 — 2026-12-14

Upgrading from 1.x: read [Upgrading](https://makkiattooo.github.io/JamRelay/operations/upgrading) first and keep a copy of your data and encryption key.

### Breaking changes

- 20 placeholder tools present up to 1.3.0 were removed; `get_server_info` was added.
- Overwriting or reordering an existing playlist requires the `playlist.destructive` permission.
- Playlists holding local files or episodes are not rewritten.
- `TRUST_PROXY=true` means exactly one proxy hop; invalid `TRUST_PROXY` or `LOG_LEVEL` stops startup.
- Foreign browser origins are refused on `/mcp`.
- Connecting a music account requires the owner to sign in.
- `MCP_OAUTH_CLIENT_ID`, `_SECRET` and `_REDIRECT_URI` are no longer read.
- `get_job_status` and `list_jobs` no longer return authorization records and can report `ready_to_commit`.

### Data safety

- Fixed playlist rewrites that could empty a playlist, and a cache that could drop newly added tracks.
- One verified write path: fresh read, snapshot, write, read back, verified rollback.
- Fixed deduplication, `skip_existing`, statistics and undo.

### Reliability and performance

- Fixed memory growth on every tool call.
- Faster request authentication; a killed server restarts without a crash loop.

### Security

- Permission checks at the point of writing, `Origin` and proxy validation, locked credential store, cleaned provider text, audit log, safe mode, updated dependencies.

### Updates and operations

- `jamrelay update` and `jamrelay rollback` with signed releases, backup, migration check, health checks and automatic rollback.
- `jamrelay restore`, `upgrade check`, `config validate`, `tools list`, `audit list`; `/livez`, `/readyz`, optional `/metrics`.
- Upgrades from 1.0 and 1.1 keep the Spotify account and client authorizations.

### Providers

- Spotify search is paged in tens, as development mode apps require.

### Known limitations

- SoundCloud, YouTube and Apple Music are experimental: tested against simulated services only.
- MCP clients other than the reference protocol tests have not been verified for this release.
- Tools declare no output schemas.
- A rewrite of more than 100 tracks spans several requests; if the process dies midway, restore the safety snapshot.

## 1.5.9 — 2026-10-20

- Add Codex CLI and Desktop MCP onboarding with safe existing-registration checks, manual configuration guidance and documented verification stages.
- Reject healthy responses from older JamRelay versions during onboarding checks to avoid confusing an existing container with the current build.
- Improve Spotify application setup guidance with field-by-field examples and the exact configured callback URL.
- Clarify Windows Docker Compose host commands and safe alternate host-port selection when another installation is using the default port.

## 1.5.8 — 2026-10-20

- Keep refreshed and nested MCP grants within the original authorization; recheck provider requests and reject owned jobs without live authorization.
- Keep revoked access/refresh tokens invalid after a new grant, including installations without an open database.
- Correct YouTube REST paths, playlist item removal/reordering and partial metadata updates; reject incomplete backup manifests.
- Update release commands and Windows configuration path fallbacks.

## 1.5.7

- Centralize model-independent MCP permissions, live per-registration scope/account/tool edits and revocation, including durable work. Filter discovery by grants and provider capabilities; default new installations to the essential profile.
- Preserve JSONC settings and backups for desktop configuration; add project/user scope selection and the optional Claude Desktop stdio bridge. Keep Docker setup on the host and verify OAuth IDs rather than application names.
- Repair browser navigation and owner-to-provider redirects; retain validated OAuth callbacks and fix the authorization icon URL. Retire 17 planning/empty-result placeholders, the obsolete artist-top-tracks endpoint stub and two misleading artist-operation aliases; the full catalog now contains 95 tools (including database tools). Repair actual personalization writes, playlist identifiers and two-way sync; splitting is explicitly preview-only.

## 1.5.6

- Load SQLite only when opening a database; filter its known Node 22 experimental notice during CLI commands, defer unrelated interactive warnings until teardown, and remove duplicate stack output. Native diagnostics remain available with `node --trace-warnings dist/cli.js …`; SQL errors, logs and existing storage are unchanged.

## 1.5.5

- Add masked owner password setup/reset with salted scrypt hashing and retained recovery/legacy access. Preserve encryption keys, OAuth stores and provider credentials.
- Correct OAuth client branding, read-only permission defaults and actionable account/grant errors.
- Separate Compose-internal health checks from host-facing client URLs; local DNS/TLS are N/A.
- Add confirmed local client configuration with backups and honest registration/authentication/discovery states, backed by migration 0013 for actual MCP discovery evidence.
- Repair TUI language-selection CI and add an isolated Docker image/network/authentication smoke job. Prepare npm/GHCR and a free self-hosted Agensi skill; publication and live provider acceptance remain owner-gated.

## 1.5.4

- Replace setup, configuration and guided connection prompts with a shared keyboard-driven terminal UI.
- Correct Docker host-facing URLs for custom published ports and provide bounded startup readiness checks.
- Keep the container listener on port 5267 and preserve existing custom HTTPS origins and credentials.

## 1.5.3

- Add guided local, tunnel, custom-domain and reverse-proxy connectivity with DNS, HTTPS, health and MCP-authentication checks.
- Expand resumable multilingual onboarding for deployment, provider credentials and MCP clients while preserving existing data and OAuth protections.
- Keep the production `proxy-addr` resolution patched at 2.0.8.

## 1.5.2

- Shorten the project landing page and simplify documentation navigation, installation guidance and Polish entry points.
- Repair corrupted Unicode and add lightweight documentation encoding/link checks.
- Keep package metadata authoritative for versioning; remove version-dependent test expectations and redundant release text.
- Remove obsolete root reports and Compose aliases; retain the deployment script’s legacy configuration and historical documentation URLs.
- No MCP, OAuth, provider, queue or SQLite behavior changes.

## 1.5.1 — Development candidate

- Add `info`, update checks/channels, changelog, project notices and notification preferences to the existing CLI without opening SQLite.
- Discover actual official npm/GitHub/GHCR publication using SemVer; show manual upgrade instructions only after verifying distribution metadata.
- Add strict static GitHub notice feed, bundled offline fallback, local read/dismiss state, atomic caches, ETags and bounded HTTPS requests.
- Offer optional passive checks during interactive setup; preserve OAuth/encryption configuration and default existing/noninteractive installations to disabled.
- Include notice feed and changelog in npm/Docker artifacts. No schema, MCP or provider changes; publication remains pending.

## 1.5.0 — Development candidate

- Prepare installable npm archive with unified `jamrelay` executable and package-relative runtime resources.
- Add terminal setup/reconfiguration, private platform paths, preserved encryption material, environment automation and offline doctor diagnostics.
- Reuse operator commands and the existing server/OAuth/SQLite migration system; no new schema migration.
- Simplify Docker Compose to one persistent service and prepare explicit-release multi-architecture GHCR builds.
- Publication pending; no npm/GHCR release or deployment.

## 1.4.0 — Development candidate

- Require owner authentication, CSRF-protected explicit provider/replacement consent, one-time session-bound initiation and validated callbacks; retain MCP OAuth and all four providers.
- Extend the existing SQLite durable queue with atomic claims, typed executor registration, provider routing, bounded retry/cooldown, client/connection ACLs, cancellation protection and at-most-once automatic commit reservation.
- Add forward migration 0012, retaining existing data; uncertain commits require local reconciliation and cannot be automatically resumed.
- Remove the complete web management application and its assets/routes. Add local `operator` commands for status, connections, client revocation, jobs, diagnostics and backups.
- Public health retains non-personal database readiness but no account inventory. Removed connection/status/grant JSON routes return 404. Legacy unowned jobs are operator-only. See `docs/operations.md` before upgrading or rolling back.
- Use `node --import tsx` for repository scripts to avoid unnecessary CLI IPC, and cap test worker concurrency without changing assertions or timeouts.
- Candidate only: no release publication, tag or deployment.

All notable changes to JamRelay are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.3.0] - 2026-09-15

### Highlights

JamRelay 1.3.0 is a production-hardening and operations release built on top of the provider-neutral architecture introduced in 1.2.0.

The release substantially improves concurrency safety, MCP request lifecycle, large-playlist processing, authorization metadata, provider capabilities, durable jobs, backup operations and the built-in Admin Console.

### Admin Console

- Expanded the owner interface into an operator-oriented Admin Console.
- Added a responsive application shell and self-hosted admin CSS/JavaScript.
- Added dedicated views for durable jobs, diagnostics and MCP tools.
- Expanded provider connection and MCP client management.
- Added connection settings and grant-management actions.
- Added job detail and supported cancel/resume controls.
- Added rate-limit and provider API-error diagnostics.
- Added safe system/runtime configuration views.
- Added a dedicated Admin Console CSP.
- Added secret-canary regression tests to prevent credentials from being rendered in administrative HTML.

### Reliability

- Serialized encrypted credential-store mutations across all instances sharing the same credential file.
- Added deterministic regression coverage for concurrent credential saves, updates and removals.
- Added bounded concurrency primitives with cancellation and stable result ordering.
- Improved MCP request lifecycle handling and cancellation propagation.
- MCP request handlers now await execution instead of running detached.
- Added operation deadline classes for interactive and heavy work.
- Improved graceful shutdown so durable work is stopped/drained before SQLite is closed.
- Isolated provider startup and health failures more defensively.

### Playlist engine

- Added a shared provider-neutral `PlaylistStateReader`.
- Centralized complete playlist pagination.
- Added support for offset and cursor/page-token pagination models.
- Fixed transfer/synchronization state handling for playlists larger than one provider page.
- Added revision-aware playlist state caching.
- Added request-scoped singleflight for duplicate expensive reads.
- Added a shared playlist mutation service.
- Reduced duplicated playlist read/write orchestration.
- Preserved deterministic ordering and conservative ordered writes.
- Added regression tests for large playlists and shared state reads.

### Providers

- Added granular playlist-operation capabilities: create, add, remove, reorder, replace and update.
- Added fail-closed checks before unsupported provider operations.
- Improved provider HTTP deadline and cancellation behavior.
- Added bounded YouTube playlist-operation concurrency.
- Added YouTube OAuth refresh singleflight to prevent concurrent refresh storms.
- Continued to keep provider-specific behavior behind adapters and explicit compatibility boundaries.
- TIDAL remains feasibility-only and is not implemented.

### MCP authorization

- Added a centralized MCP tool manifest.
- Consolidated permission and mutation metadata.
- Improved fail-closed behavior for tools missing authorization metadata.
- Strengthened connection-scoped authorization.
- Added architectural regression tests preventing generic playlist/MCP code from drifting back into direct Spotify coupling.

### Durable jobs

- Added controlled bounded batching for resolver work.
- Preserved ordered durable progress.
- Improved rate-limit-aware waiting behavior.
- Reduced unnecessary continued scheduling after provider 429 responses.
- Expanded durable-job regression coverage.
- Preserved protection against blindly repeating externally uncertain writes.

### Backup and operations

- Added application-aware backup support and `npm run backup`.
- Added backup validation tests.
- Updated operations, security and State DB documentation.
- Added release guidance for protecting `TOKEN_ENCRYPTION_KEY` separately from ordinary application backups.

### Testing

- Added regression suites covering Admin Console routes, secret rendering, architecture boundaries, backup, concurrency, credential-store races, MCP ACL behavior, playlist mutation ordering, provider-neutral playlist state, request lifecycle/cancellation, singleflight, transfer planning and YouTube token refresh behavior.
- Expanded large-playlist and provider-capability coverage.

### Security

- Prevented lost provider credentials during concurrent credential-store writes.
- Strengthened fail-closed MCP tool authorization metadata.
- Improved connection grant isolation.
- Improved provider-operation capability enforcement.
- Added permanent secret-canary rendering tests for the Admin Console.
- Preserved separation between owner authentication, MCP authentication and provider authentication.
- Provider tokens, MCP tokens, owner secrets and encryption keys remain outside administrative rendering.

### Upgrade notes

Before upgrading:

1. preserve persistent JamRelay state;
2. preserve `TOKEN_ENCRYPTION_KEY`;
3. preserve provider credentials and MCP OAuth state;
4. create a backup;
5. deploy the new version;
6. verify `/health`;
7. verify the Admin Console;
8. verify provider connections;
9. perform a read-only MCP smoke test;
10. verify writes only after read-path validation.

Recommended release validation:

```bash
npm ci
npm run check
```

See [JamRelay 1.3.0 release notes](https://github.com/makkiattooo/JamRelay/blob/v2.0.0/docs/release-1.3.0.md).

## [1.2.0] - 2026-09-14

### Highlights

JamRelay is now a provider-neutral music automation MCP server. Spotify remains
fully supported as an adapter, while SoundCloud, Apple Music, and YouTube use
their own authentication and capability boundaries.

### Multi-provider architecture

- Provider Registry, Provider Connection, connection IDs, capabilities, and
  canonical tracks/provider mappings.
- Multiple connections per provider with fail-closed write targeting.
- Zero-provider bootstrap and provider-neutral server health.

### Providers

- Spotify adapter for catalog, playlists, library, playback, and history.
- SoundCloud identity, catalog, and playlist adapter.
- Apple Music Developer Token/Music User Token integration.
- Official YouTube Data API playlist/video adapter with quota-aware behavior.
- TIDAL remains feasibility-only and is not implemented.

### Interoperability and automation

- Canonical resolver, provider-neutral import/export, and cross-provider
  transfer planning/execution.
- Playlist snapshots, verification, undo, durable jobs, rate-limit diagnostics,
  duration-based automation, and persisted playlist chapters.

### Authentication and security

- Connection Hub, owner sessions, MCP OAuth, per-connection grants and
  permissions, encrypted provider credentials, and separated auth boundaries.
- Destructive and write operations fail closed for missing or ambiguous targets.

### Persistence and documentation

- Provider-aware state, snapshots, resolver attempts, connection-scoped errors
  and rate limits, canonical listening history, and chapter persistence.
- New provider, deployment, security, transfer, import/export, chapter, and
  release documentation.

### Breaking / behavioral changes

- Spotify is no longer required at startup.
- Writes must resolve an explicit or unique capable connection.
- Provider credentials use the encrypted provider credential store rather than a
  Spotify-only runtime path.
- Provider capabilities and identity semantics differ; Spotify IDs are not
  universal track IDs.

### Upgrade notes

Back up the database, provider credential store, MCP OAuth store, and secrets.
Run `npm ci && npm run check`; startup applies forward migrations automatically.
The migration chain has no automatic down migration. See [the 1.2.0 release
guide](https://github.com/makkiattooo/JamRelay/blob/v2.0.0/docs/release-1.2.0.md).

### Known limitations

Real-provider OAuth, quota behavior, playback, and third-party MCP client
compatibility require manual verification. Apple Music Music User Tokens must
be obtained through a client context. TIDAL has no runtime adapter.

## [1.1.0] - 2026-09-13

JamRelay v1.1.0 is the largest update since the initial public release.

This release turns JamRelay from a relatively thin provider bridge into a
stateful, self-hosted music automation platform with persistent local state,
database-first track resolution, durable jobs, playlist planning and safety,
rules and recipes, personalization, local history, stronger diagnostics,
production migration management, and substantially improved deployment tooling.

### Added

#### Stateful application database

- Persistent SQLite State DB.
- Canonical track storage and normalized aliases.
- Resolver attempt history.
- Persisted Spotify API errors and rate-limit state.
- Durable jobs and per-item job state.
- Playlist snapshots and operation records.
- Persistent playlist recipes.
- Locally observed listening events.
- Persistent playlist rotation definitions.
- WAL mode, foreign-key enforcement and bounded busy timeout.

#### Database migrations

- Forward-only SQL migration management.
- Automatic startup migrations.
- Transactional migration application.
- `schema_migrations` registry.
- SHA-256 migration checksums.
- Verification of previously applied migrations.
- Detection of missing, modified and duplicate-prefix migrations.
- Schema states: `current`, `ahead`, `behind`, `unknown`.
- `npm run db:migration:new` migration generator.
- Migration integrity tests.

v1.1.0 ships:

- `0001_state_db.sql`
- `0002_playlist_engine.sql`
- `0003_playlist_recipes.sql`
- `0004_personalization_history.sql`

#### Database-first track resolution

- Persistent `TrackResolver`.
- Normalized title/artist/album resolution.
- Local canonical and alias lookup before Spotify Search.
- Immediate local return on cache hits.
- Canonical track indexing from Spotify responses.
- Verified alias persistence.
- Ambiguity handling.
- Confidence/provenance tracking.
- Passive canonical-state warming.
- Resolver diagnostics.
- Optional alternate resolver fallback.
- Spotify validation of alternate candidates.
- Rate-limit-aware lookup behavior.

#### Durable jobs

- Persisted bulk jobs.
- Per-item progress.
- Resume after restart.
- Explicit commit.
- Cancellation without history loss.
- Interrupted-job recovery.
- Retry accounting.
- Rate-limit-aware pausing and continuation.
- Protection against blindly repeating uncertain external writes.
- Expanded regression tests.

#### Rate limits and diagnostics

- Persisted Spotify rate-limit state.
- Provider/operation scoping.
- `Retry-After` handling.
- First/last occurrence and occurrence counts.
- Preflight checks before unnecessary requests.
- Request IDs.
- Structured HTTP errors.
- Normalized Spotify API errors.
- Persistent error fingerprints.
- Recent API-error inspection.
- State diagnostics.
- Secret-aware logging.

#### Smart playlist engine

- Normalized playlist-track models.
- Serializable operation plans.
- Playlist health analysis.
- Duration analysis.
- Artist and album concentration.
- Adjacent-artist repetition detection.
- Exact duplicate analysis.
- Conservative semantic duplicate detection.
- Unavailable-item detection.
- Deterministic seeded smart shuffle.
- Artist and album spacing.
- Artist balancing.
- Artist-share limits.
- Smart insertion.
- Playlist optimization.
- Filtering.
- Duration-based trimming and extension.
- Partial replacement.
- Freshening.
- Smart merge and balanced split.
- Clone and sync.
- Artist extraction, movement, removal and replacement.
- Bulk playlist editing.
- Playlist comparison.
- Operation-cost estimation.
- Integrity verification.

#### Playlist safety

- Dry-run-first behavior for smart mutations.
- Safety snapshots.
- Before/after snapshots.
- Deterministic plans and fingerprints.
- Post-write verification.
- Snapshot restoration.
- Undo for supported JamRelay-managed operations.
- Explicit partial-result reporting.

High-level lifecycle:

`ANALYZE → PLAN → DRY RUN → SNAPSHOT → EXECUTE → VERIFY → RECORD`

#### Rules and recipes

- Deterministic typed playlist rules.
- Reusable playlist constraints.
- Persistent recipes.
- Recipe versioning.
- Recipe execution through the shared playlist engine.

#### Listening history and personalization

- Persistent locally observed listening events.
- Event provenance/source/type.
- Playback progress and duration metadata.
- Session IDs and supporting evidence.
- History ingestion/querying.
- Deterministic local affinity scoring.
- Personal-affinity ranking and sorting.
- Playlist personalization.
- Recently-played avoidance.
- Rediscovery and deep-cuts workflows.
- Missing-favorites analysis.
- Artist-collection completion.
- Skip evidence and skip-pattern reports.
- Separation of observed facts from derived signals.

#### Sessions, mixes and rotations

- Deterministic session planning.
- Playlist-based session queues.
- Duration and track-count targets.
- Artist-gap constraints.
- Smart-next selection.
- Daily mix workflows.
- Weekly rotations.
- Persistent rotation definitions.
- Manual/daily/weekly cadence metadata.
- Next-due, last-planned and last-completed state.

#### Library workflows

- Liked-track synchronization.
- Inbox-style playlist workflows.
- Playlist archival.
- Playlist versioning.
- Richer playlist comparison.

#### MCP surface

- Expanded runtime registry to **103 MCP tools**.
- Added state, job, resolver, diagnostic, automation, history and personalization tools.
- Added higher-level tools that encapsulate complete workflows instead of forcing clients to coordinate every low-level Spotify write.
- Preserved core search, playlist, library and playback tools.
- Kept `get_artist_top_tracks` registered for compatibility while reporting the removed Spotify feature.

#### Deployment and container runtime

- Dedicated VPS deployment workflow.
- Optional full local lint/test validation.
- Local build validation.
- Deployment tarballs.
- SSH/SCP project upload.
- Differential asset synchronization.
- Docker Compose validation.
- Production image builds.
- Deployment locking.
- Controlled container replacement.
- Cloudflare Tunnel lifecycle handling.
- Docker/local/public health verification.
- Schema-version verification.
- Rollback image preservation.
- Automatic rollback after failed rollout.
- Persistent external data volume.
- Internal Docker network.
- Migrations shipped inside the production image.
- `/data` persistent state.
- Non-root execution.
- Read-only root filesystem.
- Dropped Linux capabilities.
- `no-new-privileges`.
- Writable `/tmp`.

#### OAuth and branding

- Branded JamRelay MCP authorization page.
- JamRelay-specific OAuth assets.
- Improved multi-client OAuth behavior.
- Continued PKCE and RFC 7591 DCR support.
- Continued public/confidential OAuth clients.
- Optional static Bearer auth.
- Complete JamRelay visual identity.
- Dark/light logos and icons.
- WebP exports.
- Browser/PWA icons.
- Open Graph and X card artwork.
- ChatGPT plugin artwork.
- Brand asset documentation.

#### Documentation and development workflow

- Repositioned docs around self-hosted music automation.
- Added database-first resolution docs.
- Added playlist automation, safety, rules and personalization docs.
- Added State DB documentation.
- Expanded errors, OAuth, deployment and client docs.
- Expanded generated MCP tool and environment references.
- Improved translation metadata/hash tooling.
- Added Husky pre-push checks.
- Expanded database, jobs, MCP, OAuth, Spotify-response and runtime tests.
- Added stricter `npm run release:check`.

#### Contribution and licensing

- Added `CLA.md`.
- Expanded `CONTRIBUTING.md`.
- Added `LICENSING.md`.
- Changed the project license to **AGPL-3.0-only**.

### Changed

- Renamed project/runtime identity to **JamRelay** across code, docs, configuration, deployment paths and environment variables.
- Consolidated production naming and removed obsolete historical aliases where appropriate.
- Repositioned JamRelay from a Spotify MCP bridge into a stateful music automation layer.
- Moved complex playlist behavior into reusable domain services.
- Made persistent local state a first-class architectural component.
- Made planning, verification, provenance and reversibility core design principles.
- Improved Spotify response/error handling.
- Improved pagination and bounded writes.
- Reduced repeated Spotify Search usage through DB-first resolution.
- Expanded `/health` with database readiness and schema version/state.
- Simplified docs navigation and reduced localized duplication.

### Fixed

- Cross-platform documentation checks.
- Docker Compose healthcheck behavior.
- Husky pre-push hook path.
- Durable-job state and retry edge cases.
- Dry-run job completion behavior.
- Duplicate migration-prefix validation.
- API error propagation.
- Rate-limit handling.
- Project naming inconsistencies.
- Production URL references.
- MCP/OAuth regression coverage.

### Security

- Switched from MIT to **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**.
- Added explicit licensing documentation.
- Improved secret-aware logging/error handling.
- Preserved encrypted Spotify token persistence.
- Hardened production containers with non-root execution, dropped capabilities, read-only root filesystem and `no-new-privileges`.
- Kept persistent state outside public web roots and ephemeral container storage.

### Upgrade notes

Existing v1.0.0 installations should review:

- JamRelay environment variable names,
- persistent `/data` storage,
- Docker Compose configuration,
- public MCP base URL,
- OAuth client configuration,
- historical TuneLink-era paths or deployment identifiers.

Database migrations are applied automatically at startup.

Do not edit migration files after they have been applied to shared or production storage.

After upgrade, `/health` should report the latest migration as both
`schemaVersion` and `expectedVersion`, with:

```json
{
  "schemaState": "current"
}
```

Production deployments should use persistent storage for `/data`.

---

## [1.0.0] - 2026-09-12

Initial public release of JamRelay.

### Added

- Spotify OAuth integration with encrypted token persistence.
- MCP Streamable HTTP transport.
- Bearer authentication.
- MCP OAuth 2.0 Authorization Code + PKCE.
- Static and multi-client OAuth configuration.
- RFC 7591 Dynamic Client Registration.
- RFC 9728 protected-resource discovery for `/mcp`.
- Spotify search, playlist, library, discovery and playback tools.
- Docker / Docker Compose deployment.
- Cloudflare Tunnel guidance.
- Multilingual VitePress documentation.
- Generated MCP tool/environment references.
- Documentation validation tooling.
- Free/low-cost hosting guidance.
- Client documentation for ChatGPT, Claude, Gemini CLI, Cursor, VS Code, Windsurf and MCP Inspector.
- End-to-end verified ChatGPT MCP OAuth integration.

### Changed

- Centralized documentation navigation.
- Added translation freshness metadata.
- Removed the assumption that local Node token storage lives under system `/data`.
- Allowed MCP OAuth to be fully disabled while rejecting partial legacy-client configuration.
- Made static `MCP_API_KEY` authentication respect `MCP_AUTH_MODE`.
- Pruned expired MCP OAuth records.
- Stopped silently resetting unreadable OAuth stores.
- Improved issuer information and DCR callback validation.

[1.3.0]: https://github.com/makkiattooo/JamRelay/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/makkiattooo/JamRelay/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/makkiattooo/JamRelay/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/makkiattooo/JamRelay/releases/tag/v1.0.0
