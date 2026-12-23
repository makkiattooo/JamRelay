# Command line

All commands start with `jamrelay`. In Docker: `docker compose exec jamrelay node dist/cli.js <command>`. Add `--json` to operator commands for machine-readable output.

| Command                                      | Purpose                         |
| -------------------------------------------- | ------------------------------- |
| `setup [--yes]`                              | first configuration             |
| `config`                                     | change settings safely          |
| `config validate`                            | check settings without starting |
| `owner password`                             | set the owner password          |
| `onboard`                                    | management menu                 |
| `connect provider spotify`                   | save Spotify app credentials    |
| `connect client NAME`                        | instructions for an assistant   |
| `connectivity`                               | public address setup and check  |
| `start`                                      | run the server                  |
| `status / doctor / diagnostics`              | health and problems             |
| `connections list`                           | music accounts                  |
| `clients list / show / permissions / revoke` | assistants and their access     |
| `tools list`                                 | tools of the active profile     |
| `jobs list / inspect / cancel / resume`      | background jobs                 |
| `audit list`                                 | who changed what                |
| `backup create / list, restore NAME --yes`   | backups                         |
| `upgrade check`                              | what an upgrade would do        |
| `update, rollback`                           | signed updates                  |
| `version, --help`                            | version and help                |
