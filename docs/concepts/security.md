# Security and your data

## Who can do what

- **Owner**: you. Signs in with the owner password to approve assistants and connect Spotify.
- **Assistant**: only the permissions you approved. Changing or removing data needs separate permissions.
- **Everyone else**: sees only the health check and sign-in pages.

## What is stored

| Data                                                                           | Where                       | Protection                |
| ------------------------------------------------------------------------------ | --------------------------- | ------------------------- |
| Spotify tokens                                                                 | `provider-credentials.json` | AES-256-GCM with your key |
| Assistant tokens                                                               | `mcp-oauth.json`            | only hashes               |
| Listening history, taste data, preferences, playlist versions, jobs, audit log | `jamrelay.db`               | file permissions          |

Nothing is sent anywhere except Spotify and, if you enable update checks, GitHub. Delete the data directory and revoke the app in your Spotify account to remove everything.

## Limits

Titles and descriptions of playlists and tracks come from other people. JamRelay strips invisible characters and shortens them, but your assistant still reads them: keep destructive permissions off unless you need them. A large change takes several requests; if the process dies midway, go back to the version saved before it.

Report vulnerabilities privately as described in [SECURITY.md](https://github.com/makkiattooo/JamRelay/blob/main/SECURITY.md).
