# Update and roll back

`jamrelay update` installs **published GitHub releases** that carry a manifest signed with the JamRelay release key. It never builds from `main` and never updates by itself.

| Command                          | Effect                                            |
| -------------------------------- | ------------------------------------------------- |
| `jamrelay update --check`        | is there a newer release?                         |
| `jamrelay update --dry-run`      | also check compatibility and disk space           |
| `jamrelay update`                | show changes, ask, install                        |
| `jamrelay update --channel beta` | include pre-releases                              |
| `jamrelay update history`        | what happened on this machine                     |
| `jamrelay rollback`              | undo the last update or finish an interrupted one |

Before replacing anything it downloads and verifies the release, stops the server, backs up data and tries the database migration on a copy. If the new version is not healthy the old one is started again. `jamrelay rollback --restore-data` also restores the data copy; changes made since are lost.

## Docker

Run the command **on the host**, not in the container; JamRelay never gets the Docker socket.

The [installer](../guide/installation.md) sets this command up. For a deployment made without it, run the installer once on the host: it finds the container and adds the matching command. The older way still works (Node.js 22.13 or later):

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
jamrelay update register --docker
```

Before an image is published, build the command from a checkout: `npm ci && npm run build && npm link`. After updating do not run `docker compose up --build`; it would rebuild old sources over the release.

## Releases without a signature

2.0.0 and older releases have no signed manifest and cannot be installed this way. Follow the [upgrade guide](upgrading.md).

## For maintainers {#for-maintainers}

Push a tag `v<version>` matching `package.json`. The workflow tests, builds the multi-platform image and package and creates a **draft**. On the machine holding the signing key:

```bash
git checkout v<version> && npm ci && npm run release:sign -- v<version>
```

The command also rebuilds `install.sh`, `install.ps1` and the uninstallers from the tag, refuses a draft whose copies differ, and lists their checksums in the signed manifest. The public addresses are described in [installer endpoints](https://github.com/makkiattooo/JamRelay/blob/main/docs/development/installers.md). Review and publish the draft. Make the container package public once, or hosts cannot pull it. Keep an encrypted copy of the key with `npm run release:backup-key -- <directory>`.
