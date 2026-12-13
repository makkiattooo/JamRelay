# Updating with `jamrelay update`

The updater installs **published GitHub releases** of `makkiattooo/JamRelay` only. It never builds
from `main`, and it never installs anything it cannot verify: a release needs a manifest signed with
a key listed in the installed program. Automatic installation does not exist.

## Commands

```powershell
jamrelay update --check
```

| Command                                           | Effect                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| `jamrelay update`                                 | show the changelog, ask, then install the newest release of the channel |
| `jamrelay update --check`                         | only report what is available                                           |
| `jamrelay update --dry-run`                       | also verify compatibility and disk space; change nothing                |
| `jamrelay update --yes`                           | do not ask                                                              |
| `jamrelay update --channel stable\|beta\|nightly` | switch channel (default `stable`)                                       |
| `jamrelay update --version 1.7.0`                 | install exactly this newer release                                      |
| `jamrelay update history`                         | what was updated or rolled back on this host                            |
| `jamrelay rollback`                               | finish an interrupted update, or undo the last one                      |
| `jamrelay rollback --restore-data`                | also restore the data copy; later changes are lost                      |

`jamrelay notifications enable` adds a hint about new releases to `status`, `info` and `doctor`.

## What an update does

1. Reads releases, verifies the manifest signature, checks version, Node.js and disk space.
2. Takes a lock, so only one update runs.
3. Downloads and verifies the image or package while the server keeps running.
4. Stops the server; running changes are allowed to finish.
5. Backs up data and configuration.
6. Migrates a **copy** of the data with the new release.
7. Replaces the program, starts it, checks `/health` and that `/mcp` still requires authentication.
8. On any failure restores the previous release, and the data only if the old release cannot use it.

Accounts, tokens, encryption key, client grants, configuration and endpoint addresses are not
changed. Backups and history are kept in the update directory (`~/.local/state/jamrelay/updates`,
`%APPDATA%\JamRelay\updates` on Windows); the three newest backups are retained. They contain
tokens: protect that directory like the data itself.

## Docker Compose

Run the command **on the host**, never in the container. The application gets no access to the
Docker socket. Install the host command once (Node.js 22.13 or newer required):

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
```

```bash
jamrelay update register --docker
```

Before the first release is published, install it from a checkout instead: `npm ci`,
`npm run build`, `npm link`. Registration finds the compose project from Docker's labels,
including containers created by 1.2.0.

The updater tags the new image with the name your compose file already uses, so the file, volume and
environment stay as they are. Do not run `docker compose up --build` afterwards: that would rebuild
the old sources over the release. If your host needs `sudo` for Docker, run `jamrelay` with `sudo`
consistently, so it always uses the same update directory.

## npm and source installations

The server must be stopped, unless you register commands of your service manager:

```bash
jamrelay update register --npm --stop "systemctl --user stop jamrelay" --start "systemctl --user start jamrelay" --health http://127.0.0.1:5267/health
```

A source installation needs a clean checkout; the updater checks out the signed release tag, runs
`npm ci` and `npm run build`.

## When something goes wrong

- **"A previous update did not finish"** (power loss, Ctrl+C): run `jamrelay rollback`.
- **Rollback failed**: the message names the backup directory. `data.tar.gz` (Docker) or `data/`
  plus `jamrelay.env` (npm/source) is the state before the update. The previous Docker image is
  tagged `jamrelay-rollback:<id>`.

## Publishing releases (maintainers)

1. Once: `npm run release:keygen`; commit the public key to `src/update/keys.ts`. Either store the
   private key as the `RELEASE_SIGNING_KEY` repository secret, or keep it offline and sign each
   draft yourself: download the `.tgz` and `image-digest.txt`, run `npm run release:manifest` with
   `RELEASE_SIGNING_KEY_FILE`, and upload `manifest.json`, `manifest.json.sig` and `SHA256SUMS`.
2. Set the version in `package.json`, tag `v<version>`, push the tag.
3. The workflow runs all checks, builds the multi-platform image and package, signs the manifest and
   creates a **draft** release. Publishing the draft makes it visible to updaters.

Releases made before the first signed one cannot be installed with `jamrelay update`; follow
[Upgrading](upgrading.md) once, then use the updater.
