# Personalisation

JamRelay ranks music by what it has seen of your listening. Everything stays in the database on your server, and every score comes with its reasons.

## What it knows

| Source                                                        | Refreshed              |
| ------------------------------------------------------------- | ---------------------- |
| Recently played tracks                                        | about every 20 minutes |
| Top tracks and artists (4 weeks, 6 months, long term)         | daily                  |
| Saved tracks and albums, followed artists, your own playlists | daily                  |
| What you said you like, dislike or exclude                    | at once                |

Spotify returns up to 50 plays per page. JamRelay walks older cursors (up to 25 pages per scan) and checks overlap with previously recorded plays. The first scan after upgrading also attempts to recover available older history. Provider retention and unobserved gaps can still prevent a complete history. Set the interval with `JAMRELAY_SYNC_MINUTES`; `0` turns background reading off.

Use `get_listening_history` with `since` (inclusive), `until` (exclusive) and `time_zone` for local calendar buckets (day, month, hour of day). Artist rankings credit every artist once per play by default; select `artist_credit: primary` for primary-only counts. Tracks consolidate known ISRCs or canonical IDs by default; select `track_grouping: release` for exact track IDs. The window counts matching observed plays, while coverage describes the whole collection. Actual listening time and skips are not provided by the recently played endpoint.

## Listening analytics

Version 2.4 uses the local database, not continuous playback polling. Use `get_listening_history` with `view: analytics`, `analytics_source: combined|history|imported`, `analytics_sort: plays|time` and any normal date, artist or track filter. Groups: track, artist, album, artist_pair, day, week, month, year, hour, weekday, platform, playlist, duration (minute bins labelled in seconds), decade. Reports include unique items, new discoveries within the observed collection, daily records, streaks, concentration, monthly trends and a Monday–Sunday hourly heatmap. Platform and release decade depend on available metadata. `listened_ms` is measured export time only. `estimated_listened_ms` assumes each API history record played the full track; `total_listened_ms` combines these without double-counting. Unknown durations are excluded and counted in `unknown_time_plays`. Time sorting uses the combined total. Estimates are not measurements. Record counts are not billable streams. `min_imported_ms` filters imported records only. Set `JAMRELAY_ANALYTICS_TIME_ZONE` to an IANA zone; an explicit query zone overrides it.

Request Extended Streaming History from Spotify's privacy page, extract the JSON on your own machine and import each audio file locally. No credentials, account names, IPs, user agents or skip flags are stored; nothing is sent to Spotify. For Docker, use a file inside the container (for example a file in its data volume). For a preview and then an import:

```bash
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --dry-run
jamrelay history import spotify-default /data/Streaming_History_Audio_0.json --authoritative --yes
jamrelay history analytics spotify-default artist 30 Europe/Warsaw combined plays
```

Only use `--authoritative` for intact, unfiltered export files. Combined analytics then uses their inclusive timestamp spans in preference to API records, with a reported suppressed-record count. This avoids counting the same plays from both sources, but does not prove complete coverage. A file with rejected music rows cannot register a span. Without that flag data is visible in the imported view; neither source is deleted. Reimporting identical records is safe. Each file is limited to 128 MiB. The import counts export entries, including short ones unless filtered. Use `--json` for machine output, or `jamrelay onboard` → Listening analytics for reports and import previews.

Live playback sampling is retired; existing `view: telemetry` data remains readable and the old interval setting is ignored.

## How a score is made

A score from 0 to 1 combines top lists (30%), liking of the artist (25%), recorded plays (20%, older plays count less, half after 90 days), saved (15%) and presence in your playlists (10%). Sources that are not available are left out and lower the reported confidence instead of the score.

- **Familiar** means that JamRelay has a record of the track. **New** means that it has none; you may still know it.
- An excluded track, album or artist never appears in a ranking, a new playlist or a suggestion. A disliked one falls far down.
- Artists you have never played score zero. JamRelay does not invent an opinion.

## Next track

`smart_next` looks at the current track, what was just played and queued, your taste and which artists you put together in your own playlists. It names its reasons and changes nothing until you agree.

## What it cannot know

Spotify does not directly report skips, and does not give new apps genres, similar artists or recommendations. JamRelay does not pretend to have them. Tempo, key and mood come from ReccoBeats and are not part of the taste profile.

## Delete it

Remove a preference by asking for it. To forget everything, stop the server and delete the database, or keep background reading off from the start.
