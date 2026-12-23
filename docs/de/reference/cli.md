# Befehlszeile

Alle Befehle beginnen mit `jamrelay`. In Docker: `docker compose exec jamrelay node dist/cli.js <command>`. Füge bei Verwaltungsbefehlen `--json` hinzu, um maschinenlesbare Ausgabe zu erhalten.

| Befehl                                       | Zweck                                     |
| -------------------------------------------- | ----------------------------------------- |
| `setup [--yes]`                              | erste Konfiguration                       |
| `config`                                     | Einstellungen sicher ändern               |
| `config validate`                            | Einstellungen prüfen, ohne zu starten     |
| `owner password`                             | das Inhaberpasswort setzen                |
| `onboard`                                    | Verwaltungsmenü                           |
| `connect provider spotify`                   | Zugangsdaten der Spotify-App speichern    |
| `connect client NAME`                        | Anleitung für einen Assistenten           |
| `connectivity`                               | öffentliche Adresse einrichten und prüfen |
| `start`                                      | den Server starten                        |
| `status / doctor / diagnostics`              | Zustand und Probleme                      |
| `connections list`                           | Musikkonten                               |
| `clients list / show / permissions / revoke` | Assistenten und ihr Zugriff               |
| `tools list`                                 | Tools des aktiven Profils                 |
| `jobs list / inspect / cancel / resume`      | Hintergrundaufgaben                       |
| `audit list`                                 | wer was geändert hat                      |
| `backup create / list, restore NAME --yes`   | Backups                                   |
| `upgrade check`                              | was ein Upgrade tun würde                 |
| `update, rollback`                           | signierte Updates                         |
| `version, --help`                            | Version und Hilfe                         |

`status` zeigt die Version des Befehls und des laufenden Servers, den Commit, die Datenbankversion, die Musikkonten und wie viel Hörverlauf erfasst ist. `doctor` prüft Einstellungen, Port, Datenbank und öffentliche Adresse und sagt, was bei jedem Problem zu tun ist. `doctor` endet mit einem Fehlercode, wenn etwas nicht stimmt, und eignet sich so für Skripte.
