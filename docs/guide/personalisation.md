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

## How a score is made

A score from 0 to 1 combines top lists (30%), liking of the artist (25%), recorded plays (20%, older plays count less, half after 90 days), saved (15%) and presence in your playlists (10%). Sources that are not available are left out and lower the reported confidence instead of the score.

- **Familiar** means that JamRelay has a record of the track. **New** means that it has none; you may still know it.
- An excluded track, album or artist never appears in a ranking, a new playlist or a suggestion. A disliked one falls far down.
- Artists you have never played score zero. JamRelay does not invent an opinion.

## Next track

`smart_next` looks at the current track, what was just played and queued, your taste and which artists you put together in your own playlists. It names its reasons and changes nothing until you agree.

## What it cannot know

Spotify does not report skips, and does not give new apps genres, similar artists or recommendations. JamRelay does not pretend to have them. Tempo, key and mood come from ReccoBeats and are not part of the taste profile.

## Delete it

Remove a preference by asking for it. To forget everything, stop the server and delete the database, or keep background reading off from the start.
