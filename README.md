<p align="center">
  <img src="assets/logos/jamrelay-logo-dark.png.png" alt="JamRelay" width="320">
</p>

# JamRelay

Your own server that lets ChatGPT, Claude and other MCP assistants search Spotify, build playlists and control playback.

[**Documentation**](https://makkiattooo.github.io/JamRelay/) · [Install](docs/guide/installation.md) · [Quick start](docs/guide/quick-start.md) · [What to ask for](docs/guide/examples.md) · [Tools](docs/reference/tools.md)

[Polski](docs/pl/guide/quick-start.md) · [Deutsch](docs/de/guide/quick-start.md) · [Español](docs/es/guide/quick-start.md) · [Français](docs/fr/guide/quick-start.md)

## Quick start

Windows (PowerShell):

```powershell
irm https://jamrelay.com/i | iex
```

Linux and macOS:

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

The installer verifies the signed release, asks before it changes anything and starts JamRelay on this computer. Run it again to update or repair. See [all options, supported systems and how to check the script first](docs/guide/installation.md), or [install manually with Docker Compose](docs/guide/installation.md#manual-installation).

You also need a Spotify Premium account: [approve Spotify access](docs/guide/spotify.md) and [connect your assistant](docs/guide/clients.md).

## What you get

- 47 tools for search, discographies, library, playlists, playback, listening history, tempo, key and lyrics
- Playlist edits you see before they are written, checked afterwards and undone on request
- Rankings, mixes and next-track suggestions from your own listening, each with its reasons
- [Local listening analytics](docs/guide/personalisation.md), extended Spotify history import, activity heatmaps and listening records without ongoing playback polling
- Per-assistant permissions, safe mode and an audit log
- Encrypted Spotify tokens, no telemetry
- Backup, restore and signed updates with rollback

Spotify is the supported music service. Coming from 2.0? Read the [upgrade guide](docs/operations/upgrading.md).

## Project

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [License](LICENSING.md) (AGPL-3.0-only)

Unofficial community project, not affiliated with Spotify or AI platform vendors.
