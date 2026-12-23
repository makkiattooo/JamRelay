# Quick start

In about fifteen minutes JamRelay runs on your computer and is connected to your Spotify account.

## What you need

|                                                                                                 |                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A computer or server                                                                            | Windows, macOS or Linux, about 200 MB of free memory   |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine with Compose | runs JamRelay for you                                  |
| [Git](https://git-scm.com/downloads)                                                            | downloads JamRelay                                     |
| A Spotify account with Premium                                                                  | Spotify requires it for the developer app and playback |

Open a terminal (on Windows: PowerShell) and run the commands one after another.

## 1. Download

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
```

## 2. Set up

```bash
docker compose run --rm -it jamrelay setup
```

Pick your language and choose an owner password. It protects approvals, so use one you do not use elsewhere.

## 3. Add your Spotify app

Create the app as described in [Connect Spotify](spotify.md), then:

```bash
docker compose run --rm -it jamrelay connect provider spotify
```

## 4. Start

```bash
docker compose up -d --wait
```

## 5. Allow JamRelay to use your account

1. Open `http://127.0.0.1:5267/owner/login` and sign in with the owner password.
2. Open `http://127.0.0.1:5267/auth/providers/spotify/start` and approve.

Check that it works:

```bash
docker compose exec jamrelay node dist/cli.js connections list
```

## Next

1. [Connect an AI assistant](clients.md). Cloud assistants such as ChatGPT need a [public HTTPS address](public-access.md) first.
2. See [what to ask for](examples.md).
