# Command line

Every command starts with `jamrelay`. This page is generated from the command list the program itself uses, so it matches `jamrelay --help`.

## Setup and configuration {#setup}

| Command                         | Purpose                                                     | Options |
| ------------------------------- | ----------------------------------------------------------- | ------- |
| `jamrelay setup`                | Install or review the installation (safe to repeat)         | `--yes` |
| `jamrelay config`               | Guided editing of the configuration (same as `config edit`) |         |
| `jamrelay config show`          | All settings; secrets are masked                            |         |
| `jamrelay config get KEY`       | Print one setting                                           |         |
| `jamrelay config set KEY VALUE` | Change one setting after validating it                      |         |
| `jamrelay config edit`          | Guided editing of the configuration                         |         |
| `jamrelay config validate`      | Check the configuration                                     |         |
| `jamrelay owner password`       | Set or change the owner password                            |         |
| `jamrelay onboard`              | Management menu                                             |         |
| `jamrelay connectivity`         | Configure or check public access                            |         |

## Service and diagnostics {#service}

| Command                       | Purpose                                         | Options                                                 |
| ----------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| `jamrelay start`              | Start the server                                |                                                         |
| `jamrelay stop`               | Stop the server                                 |                                                         |
| `jamrelay restart`            | Restart the server and wait until it is healthy |                                                         |
| `jamrelay status`             | Operational overview                            |                                                         |
| `jamrelay health`             | Is the server ready? Exit code 0 or 1           |                                                         |
| `jamrelay logs`               | Server logs                                     | `--tail …` `--since …` `--follow` `--errors` `--grep …` |
| `jamrelay doctor`             | Find problems; `--fix` repairs the safe ones    | `--fix`                                                 |
| `jamrelay diagnostics`        | State details for troubleshooting               |                                                         |
| `jamrelay audit list [COUNT]` | Recent changes made by clients                  |                                                         |
| `jamrelay jobs list`          | Background tasks                                |                                                         |
| `jamrelay jobs inspect ID`    | One task                                        |                                                         |
| `jamrelay jobs cancel ID`     | Cancel a task                                   |                                                         |
| `jamrelay jobs resume ID`     | Resume a task                                   |                                                         |

## Music services and MCP clients {#connections}

| Command                                 | Purpose                                     | Options                                         |
| --------------------------------------- | ------------------------------------------- | ----------------------------------------------- |
| `jamrelay connect provider spotify`     | Connect or re-authorize Spotify             |                                                 |
| `jamrelay connect client NAME`          | Instructions for ChatGPT, Claude and others | `--verify`                                      |
| `jamrelay connections list`             | Connected music accounts                    |                                                 |
| `jamrelay connections inspect [ID]`     | Scopes, missing permissions and rate limits |                                                 |
| `jamrelay clients list`                 | Registered MCP clients                      |                                                 |
| `jamrelay clients show ID`              | One client                                  |                                                 |
| `jamrelay clients permissions [set] ID` | See or change what a client may do          | `--permissions …` `--connections …` `--tools …` |
| `jamrelay clients policy [set]`         | Default permissions for new clients         | `--permissions …` `--tools …`                   |
| `jamrelay clients revoke ID`            | Remove a client’s access                    |                                                 |
| `jamrelay tools list`                   | MCP tools offered to clients                |                                                 |

## Updates {#updates}

| Command                                           | Purpose                                              | Options                                                                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `jamrelay update`                                 | Install the latest release, with backup and rollback | `--check` `--dry-run` `--channel …` `--version …` `--docker` `--npm` `--source` `--stop …` `--start …` `--health …` `--refresh` `--offline` |
| `jamrelay update history`                         | Past updates and rollbacks                           |                                                                                                                                             |
| `jamrelay update register`                        | Tell the updater which installation to manage        | `--docker` `--npm` `--source` `--stop …` `--start …` `--health …`                                                                           |
| `jamrelay update channel [stable\|beta\|nightly]` | Show or choose the release channel                   |                                                                                                                                             |
| `jamrelay rollback`                               | Return to the previous version                       | `--restore-data`                                                                                                                            |
| `jamrelay upgrade check`                          | Database migrations waiting to run                   |                                                                                                                                             |

## Backups and data {#data}

| Command                                                                      | Purpose                                             | Options                       |
| ---------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------- |
| `jamrelay backup create`                                                     | Back up the database and credentials                |                               |
| `jamrelay backup list`                                                       | Backups with size and state                         |                               |
| `jamrelay backup inspect NAME`                                               | Contents of one backup                              |                               |
| `jamrelay backup verify [NAME]`                                              | Check that a backup can be restored                 |                               |
| `jamrelay restore NAME`                                                      | Replace the data with a backup                      | `--dry-run`                   |
| `jamrelay history analytics [ACCOUNT] [GROUP] [DAYS] [ZONE] [SOURCE] [SORT]` | Local listening analytics and rankings              |                               |
| `jamrelay history import ACCOUNT FILE`                                       | Import a Spotify extended history JSON file locally | `--dry-run` `--authoritative` |
| `jamrelay history status`                                                    | Listening history: coverage and freshness           |                               |
| `jamrelay cache status`                                                      | Cached catalogue data                               |                               |

## Information {#information}

| Command                                           | Purpose                 | Options                                          |
| ------------------------------------------------- | ----------------------- | ------------------------------------------------ |
| `jamrelay info`                                   | Installation details    |                                                  |
| `jamrelay version`                                | Installed version       |                                                  |
| `jamrelay changelog`                              | Release notes           | `--latest` `--version …` `--refresh` `--offline` |
| `jamrelay notices [read\|dismiss ID]`             | Project notices         | `--all` `--refresh` `--offline`                  |
| `jamrelay notifications status\|enable\|disable`  | Optional update hints   |                                                  |
| `jamrelay completion bash\|zsh\|fish\|powershell` | Shell completion script |                                                  |
| `jamrelay help [COMMAND]`                         | Help for a command      |                                                  |

## Options for every command {#global}

`--help`, `--json` (machine-readable result on stdout), `--quiet` (errors only), `--verbose`, `--debug` (stack trace on failure), `--no-color`, `--yes` (answer the confirmation).

## On a Docker host {#host}

Install the command once (Node.js 22.13 or later on the host). It handles `start`, `stop`, `restart`, `logs`, `status`, `doctor` and `update` itself and runs everything else inside the container. Run it again to repair it.

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
```

If the shell answers `command not found`, the command is not installed or its directory is not on `PATH`; the installer prints where it put it. On a machine without JamRelay, `jamrelay setup` creates a Docker deployment.

## Setup {#running-setup}

`jamrelay setup` recognises a new, unfinished, broken or working installation. A working one is changed only if you choose to. `Esc` goes back a step, `Ctrl+C` cancels and saves nothing. For automation use `jamrelay setup --yes` with settings in environment variables.

## Exit codes and scripts {#codes}

`0` success, `1` failure or not healthy, `2` wrong command or option, `130` cancelled. Results go to stdout, progress and errors to stderr. Without a terminal no question is asked: add `--yes` where a confirmation is needed.

## When something is wrong {#diagnose}

`jamrelay doctor` checks settings, files, database, server, public address, Spotify and backups and says what to do. It changes nothing; `doctor --fix` applies safe repairs and reports them. `jamrelay logs --errors` shows recent errors.

## Coming from 2.1 {#migrate}

- Bare `jamrelay config` still opens guided editing; `config show`, `get` and `set` are new.
- Commands no longer clear the screen.
- Human output of operator commands is now formatted text. Scripts must pass `--json`.
- After updating a Docker host, run the installer above once so the host command matches the server.
