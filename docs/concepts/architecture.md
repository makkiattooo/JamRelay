# Architecture

One Node.js process: an Express server speaking the Model Context Protocol (Streamable HTTP, stateless, protocol revisions up to 2026-07-28).

```text
AI assistant ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                               │
                               ├─ permissions, safe mode, audit log
                               ├─ playlist pipeline: snapshot → write → verify → restore
                               └─ SQLite state + encrypted credentials
```

- **MCP layer** registers tools and enforces permissions on every call.
- **Playlist pipeline** is the only path that rewrites an existing playlist.
- **Provider adapters** translate Spotify responses into one model. Spotify is the only released provider; the adapter interface allows others later.
- **Storage** is SQLite plus three JSON files in the data directory.
- **Jobs** process large additions in the background and ask for a commit before writing.
