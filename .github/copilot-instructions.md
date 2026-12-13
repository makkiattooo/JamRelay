# JamRelay repository instructions

## Setup and validation

- Requires Node.js 22.13 or newer. Install exactly the lockfile state with `npm ci`.
- Copy `.env.example` to `.env` for local development. Never commit credentials, tokens, encryption keys, private account identifiers, or runtime data under `data/`.
- The development server runs with `npm run dev`; it uses `src/index.ts` and reloads on TypeScript changes.
- Start an already-built package with `npm start`; build it first with `npm run build`.
- Run the complete repository check with `npm run check`. It generates docs, checks docs and formatting, lints, typechecks, tests, builds, and builds VitePress docs.
- Run individual quality stages with `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, or `npm run build`.
- Format source and docs with `npm run format`.
- Run one test file with `npm test -- tests/provider-registry.test.ts`.
- Run one named test with `npm test -- tests/provider-registry.test.ts -t "exact test name"`.
- The Docker smoke test is `bash scripts/smoke-docker.sh`; CI also runs `npm run check`.

## Architecture

- JamRelay is a self-hosted Express 5 and MCP server. `src/index.ts` composes configuration, OAuth, provider adapters, SQLite, routes, and MCP registration; `src/cli.ts` is the operator CLI entry point.
- MCP tools are provider-neutral. `src/mcp/tools.ts` and `src/mcp/helpers.ts` register and implement the public tool surface; `src/mcp/tool-manifest.ts` owns tool security metadata and execution classification.
- Provider integrations live in `src/spotify/`, `src/soundcloud/`, `src/apple-music/`, and `src/youtube/`. Shared provider contracts and capability discovery live under `src/providers/`.
- `ProviderRegistry` resolves connections and capabilities. Reads may prefer a connection and fall back, while writes fail closed: an ambiguous or unavailable explicit write target must not be replaced silently.
- `PlaylistGateway` is the provider-neutral playlist write transport. It resolves one connection by capability and enforces MCP permissions; shared playlist code should not construct provider URLs or import provider clients.
- The persistent SQLite State DB is initialized in `src/db/database.ts`. Durable jobs, snapshots, rate limits, API errors, personalization history, and provider state are separate concerns under `src/db/` and `src/playlists/`.
- MCP OAuth and provider OAuth/credentials are separate trust boundaries. Provider credentials use the encrypted, connection-scoped credential store; MCP OAuth records use the MCP OAuth store.
- Canonical music entities and state are provider-independent. Normalize provider responses at the adapter or resolver boundary rather than leaking provider-specific shapes into MCP/tool and playlist code.
- MCP request-specific grants and context are carried by `src/mcp/context.ts` using `AsyncLocalStorage`. Authorization in delegated or queued work may only narrow the parent grant.

## Repository conventions

- Additive provider support should implement the interfaces in `src/providers/capabilities.ts` and register a `ProviderConnection` adapter with `ProviderRegistry`; do not make Spotify or another provider a boot prerequisite.
- Write operations must select an explicit connection/capability and must not be automatically retried. Safe reads may use bounded retry/backoff behavior already implemented in provider HTTP/retry helpers.
- Every public MCP tool needs security metadata in `src/mcp/tool-manifest.ts`. When adding or changing tool registrations, update tests and run `npm run docs:generate`; `docs/tools.md` and `docs/tools-reference.md` are generated and must not be edited by hand.
- Environment variables are declared and validated through Zod in `src/config.ts`, with matching examples in `.env.example`. Provider credential groups require complete, matched configuration and encrypted credential storage requires `TOKEN_ENCRYPTION_KEY`.
- Database migrations are forward-only SQL files named `NNNN_snake_case.sql`. Create one with `npm run db:migration:new -- add-track-isrc`; review and commit the SQL plus compatible application code. Never edit an already-applied or shared migration. Use expand/deploy/contract compatibility and add tests under `tests/database.test.ts` or related database/provider tests.
- Keep `.js` suffixes in relative TypeScript imports (`NodeNext` resolution), for example `./mcp/tools.js`, and keep source under `src/` strictly typed with `tsc`.
- Prefer Vitest's existing fixtures and mocked provider responses. Tests live in `tests/*.test.ts`; database tests commonly use temporary migration directories and temporary data directories rather than live `data/jamrelay.db`.
- English is canonical documentation. Update English docs for public behavior/configuration/security changes; run `npm run docs:generate` after tool or environment changes. Translation synchronization and generated VitePress output are handled by repository scripts rather than manual edits across every locale.
- Preserve public tool names and behavior unless a documented breaking change is intentional. Security-sensitive changes to OAuth, authorization, encryption, network exposure, validation, redirects, dynamic registration, or persistence require conservative review.
