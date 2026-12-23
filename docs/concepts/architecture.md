# Architecture

One Node.js process: an Express server speaking the Model Context Protocol (Streamable HTTP, stateless).

```text
AI assistant ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                               │
                               ├─ permissions, safe mode, audit log
                               ├─ catalogue: matching, discographies, cache
                               ├─ taste: history, scores, preferences
                               ├─ playlists: source → operations → plan → write → verify
                               └─ SQLite + encrypted credentials
```

| Part            | Job                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/mcp`       | tools, their profiles and permissions; every call is checked here. Contains no music logic                    |
| `src/catalog`   | finds the right recording, explains its confidence, reads and classifies discographies                        |
| `src/taste`     | reads listening data in the background, computes scores with reasons                                          |
| `src/playlists` | one engine for all edits. `operations` is pure calculation, `writer` is the only path that changes a playlist |
| `src/providers` | one model for tracks, albums and playlists. Only `src/spotify` knows Spotify's format                         |
| `src/db`        | database, migrations, background jobs                                                                         |

## Decisions worth knowing

- **A plan stores the resulting order**, not the wish. What was previewed is what is written, or nothing is.
- **Two identities.** A track is the same if its Spotify ID is the same; a _recording_ is the same if title, artists, version and length agree, or the ISRC does. Duplicates, whether you already have a track, and taste all use the recording.
- **Nothing fails silently.** Unknown parameters are refused, unmet wishes are reported, unclear titles come back with alternatives.
- **No assistant inside.** JamRelay calculates; understanding language is the job of the assistant.

## Database

SQLite in the data directory. Numbered SQL files in `db/migrations` run in order at start, each in a transaction, after an automatic backup. A database that is newer than the program is refused. `jamrelay status` shows the version.

## Limits of Spotify

Requests are grouped, cached (albums 30 days, discographies 3 days) and held back together when Spotify asks to wait. New Spotify apps have a daily allowance per kind of request; when it is used up, JamRelay says until when, and continues with what it already knows where it can.
