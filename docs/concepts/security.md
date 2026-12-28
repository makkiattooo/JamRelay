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

Nothing is sent anywhere except Spotify, the two services below when you use their tools, and, if you enable update checks, GitHub.

Tempo, key and lyrics are not available from Spotify, so the tools that need them ask two other free services: [ReccoBeats](https://reccobeats.com) gets ISRCs or Spotify track IDs, [LRCLIB](https://lrclib.net) gets artist, title and length. No account data or tokens go to them, nothing is sent until such a tool is used, and answers are cached in `jamrelay.db`. Delete the data directory and revoke the app in your Spotify account to remove everything.

## Limits

Titles and descriptions of playlists and tracks come from other people. JamRelay strips invisible characters and shortens them, but your assistant still reads them: keep destructive permissions off unless you need them. A large change takes several requests; if the process dies midway, go back to the version saved before it.

The one-command installer accepts only published releases signed with the JamRelay key and sends nothing about you. The script itself is protected by HTTPS alone; [check it before you run it](../guide/installation.md) if that is not enough.

Report vulnerabilities privately as described in [SECURITY.md](https://github.com/makkiattooo/JamRelay/blob/main/SECURITY.md).
