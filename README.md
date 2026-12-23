<p align="center">
  <img src="assets/logos/jamrelay-logo-dark.png.png" alt="JamRelay" width="320">
</p>

# JamRelay

Your own server that lets ChatGPT, Claude and other MCP assistants search Spotify, build playlists and control playback.

[**Documentation**](https://makkiattooo.github.io/JamRelay/) · [Quick start](docs/guide/quick-start.md) · [Po polsku](docs/pl/guide/quick-start.md)

## Quick start

You need Docker, Git and a Spotify Premium account.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
docker compose run --rm -it jamrelay setup
docker compose run --rm -it jamrelay connect provider spotify
docker compose up -d --wait
```

Then [approve Spotify access](docs/guide/spotify.md) and [connect your assistant](docs/guide/clients.md).

## What you get

- Search, playlists, library, playback and listening history as MCP tools
- Playlist rewrites with snapshot, verification and undo
- Per-assistant permissions, safe mode and an audit log
- Encrypted Spotify tokens, no telemetry
- Backup, restore and signed updates with rollback

Spotify is the supported music service.

## Project

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [License](LICENSING.md) (AGPL-3.0-only)

Unofficial community project, not affiliated with Spotify or AI platform vendors.
