# Playlists

## Preview, then apply

Every change to the content of a playlist is made in two steps:

1. A **plan** tool works out the exact result, says what will be added, removed and moved, and which wishes cannot be met. It writes nothing.
2. `apply_plan` writes exactly that result.

A plan lasts 24 hours and can be applied once. If somebody changes the playlist in between, nothing is written and the assistant has to preview again.

When a plan is applied, JamRelay saves the current version, writes only the difference where possible (so "date added" survives), reads the playlist again and compares it. Spotify has no transactions: a large change takes several requests. If one fails, JamRelay restores the saved version, and tells you if that failed too.

## Operations

`plan_playlist_edit` runs a list of operations **in the given order**. The next one works on the result of the previous one, so later operations win: sort first, then space.

| Operation            | What it does                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `dedupe`             | removes duplicates: the `exact` track, the same `recording` on any release, or the `song` in any version |
| `remove`, `keep`     | by artist, album, title, version, year, length, date added, last play or taste                           |
| `limit`              | at most so many tracks, or such a share, per artist or album                                             |
| `sort`               | by taste, title, artist, album, release, date added, length, last play or number of plays                |
| `shuffle`            | random order; the same `seed` gives the same order                                                       |
| `space`              | keeps tracks of one artist or album apart, can leave the first and last tracks alone                     |
| `move`, `move_range` | moves matching tracks, or a range                                                                        |
| `add`, `set`         | adds tracks from a source, or replaces everything with it                                                |
| `trim`, `extend`     | shortens or fills up to a length or number of tracks                                                     |
| `refresh`            | exchanges a share of the playlist for tracks from a source                                               |

A wish that cannot be fully met, for example a gap in a playlist with only two artists, is reported as not satisfied. With `strict` the plan is blocked instead. Save operations you use often as a **recipe**.

## Sources

`add`, `set`, `extend`, `refresh` and new playlists take tracks from: given tracks, playlists, albums, an artist's discography, saved tracks, saved albums, top tracks, listening history, favourite artists or new releases.

## New playlists

`plan_playlist_build` collects tracks from sources, removes what you exclude, ranks the rest, picks within your limits and orders the result. The preview shows how many tracks were left at each stage. Presets give a starting point; every setting can be changed:

| Preset         | Idea                                                      |
| -------------- | --------------------------------------------------------- |
| `daily_mix`    | 90 minutes, mostly familiar, some new, nothing from today |
| `favorites`    | what you listen to most                                   |
| `discovery`    | tracks you have no record of, by artists you like         |
| `rediscover`   | favourites you have not played for 60 days                |
| `deep_cuts`    | unknown tracks by your ten favourite artists              |
| `new_releases` | the last 60 days from artists you like                    |

## Versions and undo {#versions-and-undo}

JamRelay saves a version before and after each of its changes. Ask to undo the last change, go back to any saved version, or compare a version with the playlist of today. Local files and podcast episodes cannot be added again through Spotify; if a version contained some that are gone, the plan says so.

## Long lists

Adding many titles runs in the background. It finishes by itself when every title is clear, survives a restart, and stops to ask only when a title is ambiguous. `get_operation` shows the progress; `manage_operation` cancels or resumes.
