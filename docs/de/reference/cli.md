# Befehlszeile

Jeder Befehl beginnt mit `jamrelay`. Die Seite wird aus derselben Befehlsliste erzeugt, die das Programm benutzt, und entspricht `jamrelay --help`.

## Einrichtung und Konfiguration {#setup}

| Befehl                          | Zweck                                       | Optionen |
| ------------------------------- | ------------------------------------------- | -------- |
| `jamrelay setup`                | Installieren oder prüfen (wiederholbar)     | `--yes`  |
| `jamrelay config`               | Geführte Bearbeitung (wie `config edit`)    |          |
| `jamrelay config show`          | Alle Einstellungen; Geheimnisse verdeckt    |          |
| `jamrelay config get KEY`       | Eine Einstellung ausgeben                   |          |
| `jamrelay config set KEY VALUE` | Eine Einstellung nach Prüfung ändern        |          |
| `jamrelay config edit`          | Geführte Bearbeitung                        |          |
| `jamrelay config validate`      | Konfiguration prüfen                        |          |
| `jamrelay owner password`       | Besitzerpasswort festlegen                  |          |
| `jamrelay onboard`              | Verwaltungsmenü                             |          |
| `jamrelay connectivity`         | Öffentlichen Zugriff einrichten oder prüfen |          |

## Dienst und Diagnose {#service}

| Befehl                        | Zweck                                     | Optionen                                                |
| ----------------------------- | ----------------------------------------- | ------------------------------------------------------- |
| `jamrelay start`              | Server starten                            |                                                         |
| `jamrelay stop`               | Server stoppen                            |                                                         |
| `jamrelay restart`            | Neu starten und auf Bereitschaft warten   |                                                         |
| `jamrelay status`             | Betriebsübersicht                         |                                                         |
| `jamrelay health`             | Ist der Server bereit? Exit-Code 0 oder 1 |                                                         |
| `jamrelay logs`               | Serverprotokolle                          | `--tail …` `--since …` `--follow` `--errors` `--grep …` |
| `jamrelay doctor`             | Probleme finden; `--fix` behebt sichere   | `--fix`                                                 |
| `jamrelay diagnostics`        | Zustandsdetails                           |                                                         |
| `jamrelay audit list [COUNT]` | Letzte Änderungen der Clients             |                                                         |
| `jamrelay jobs list`          | Hintergrundaufgaben                       |                                                         |
| `jamrelay jobs inspect ID`    | Eine Aufgabe                              |                                                         |
| `jamrelay jobs cancel ID`     | Aufgabe abbrechen                         |                                                         |
| `jamrelay jobs resume ID`     | Aufgabe fortsetzen                        |                                                         |

## Musikdienste und MCP-Clients {#connections}

| Befehl                                  | Zweck                                   | Optionen                                        |
| --------------------------------------- | --------------------------------------- | ----------------------------------------------- |
| `jamrelay connect provider spotify`     | Spotify verbinden oder neu autorisieren |                                                 |
| `jamrelay connect client NAME`          | Anleitung für ChatGPT, Claude u. a.     | `--verify`                                      |
| `jamrelay connections list`             | Verbundene Konten                       |                                                 |
| `jamrelay connections inspect [ID]`     | Berechtigungen und Limits               |                                                 |
| `jamrelay clients list`                 | Registrierte MCP-Clients                |                                                 |
| `jamrelay clients show ID`              | Ein Client                              |                                                 |
| `jamrelay clients permissions [set] ID` | Rechte eines Clients                    | `--permissions …` `--connections …` `--tools …` |
| `jamrelay clients policy [set]`         | Standardrechte neuer Clients            | `--permissions …` `--tools …`                   |
| `jamrelay clients revoke ID`            | Zugriff entziehen                       |                                                 |
| `jamrelay tools list`                   | Angebotene MCP-Werkzeuge                |                                                 |

## Updates {#updates}

| Befehl                                            | Zweck                                     | Optionen                                                                                                                                    |
| ------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `jamrelay update`                                 | Neue Version installieren (mit Sicherung) | `--check` `--dry-run` `--channel …` `--version …` `--docker` `--npm` `--source` `--stop …` `--start …` `--health …` `--refresh` `--offline` |
| `jamrelay update history`                         | Update-Verlauf                            |                                                                                                                                             |
| `jamrelay update register`                        | Zu verwaltende Installation angeben       | `--docker` `--npm` `--source` `--stop …` `--start …` `--health …`                                                                           |
| `jamrelay update channel [stable\|beta\|nightly]` | Release-Kanal                             |                                                                                                                                             |
| `jamrelay rollback`                               | Zur vorherigen Version zurück             | `--restore-data`                                                                                                                            |
| `jamrelay upgrade check`                          | Ausstehende Migrationen                   |                                                                                                                                             |

## Sicherungen und Daten {#data}

| Befehl                                                                       | Zweck                                         | Optionen                      |
| ---------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------- |
| `jamrelay backup create`                                                     | Datenbank und Zugangsdaten sichern            |                               |
| `jamrelay backup list`                                                       | Sicherungen auflisten                         |                               |
| `jamrelay backup inspect NAME`                                               | Inhalt einer Sicherung                        |                               |
| `jamrelay backup verify [NAME]`                                              | Wiederherstellbarkeit prüfen                  |                               |
| `jamrelay restore NAME`                                                      | Daten aus Sicherung wiederherstellen          | `--dry-run`                   |
| `jamrelay history analytics [ACCOUNT] [GROUP] [DAYS] [ZONE] [SOURCE] [SORT]` | Lokale Hörstatistik und Ranglisten            |                               |
| `jamrelay history import ACCOUNT FILE`                                       | Erweiterten Spotify-Verlauf lokal importieren | `--dry-run` `--authoritative` |
| `jamrelay history status`                                                    | Hörverlauf: Abdeckung                         |                               |
| `jamrelay cache status`                                                      | Zwischengespeicherte Daten                    |                               |

## Informationen {#information}

| Befehl                                            | Zweck                   | Optionen                                         |
| ------------------------------------------------- | ----------------------- | ------------------------------------------------ |
| `jamrelay info`                                   | Installationsdetails    |                                                  |
| `jamrelay version`                                | Version                 |                                                  |
| `jamrelay changelog`                              | Änderungen              | `--latest` `--version …` `--refresh` `--offline` |
| `jamrelay notices [read\|dismiss ID]`             | Projekthinweise         | `--all` `--refresh` `--offline`                  |
| `jamrelay notifications status\|enable\|disable`  | Update-Hinweise         |                                                  |
| `jamrelay completion bash\|zsh\|fish\|powershell` | Shell-Vervollständigung |                                                  |
| `jamrelay help [COMMAND]`                         | Hilfe zu einem Befehl   |                                                  |

## Optionen aller Befehle {#global}

`--help`, `--json` (maschinenlesbares Ergebnis auf stdout), `--quiet` (nur Fehler), `--verbose`, `--debug` (Stacktrace bei Fehlern), `--no-color`, `--yes` (Bestätigung vorab).

## Auf einem Docker-Host {#host}

Installieren Sie den Befehl einmal (Node.js 22.13+ auf dem Host). `start`, `stop`, `restart`, `logs`, `status`, `doctor` und `update` führt er selbst aus, alles andere im Container. Erneutes Ausführen repariert ihn.

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
```

Meldet die Shell `command not found`, ist der Befehl nicht installiert oder sein Verzeichnis fehlt in `PATH`; das Installationsskript nennt den Ort. Ohne vorhandenes JamRelay legt `jamrelay setup` eine Docker-Installation an.

## Einrichtung {#running-setup}

`jamrelay setup` erkennt neue, unvollständige, fehlerhafte und funktionierende Installationen. Eine funktionierende wird nur auf Wunsch geändert. `Esc` geht einen Schritt zurück, `Ctrl+C` bricht ohne Speichern ab. Für Automatisierung: `jamrelay setup --yes` mit Umgebungsvariablen.

## Exit-Codes und Skripte {#codes}

`0` Erfolg, `1` Fehler oder nicht gesund, `2` falscher Befehl oder Option, `130` abgebrochen. Ergebnisse gehen auf stdout, Fortschritt und Fehler auf stderr. Ohne Terminal wird nichts gefragt: nötige Bestätigungen mit `--yes` geben.

## Wenn etwas nicht geht {#diagnose}

`jamrelay doctor` prüft Einstellungen, Dateien, Datenbank, Server, öffentliche Adresse, Spotify und Sicherungen und nennt die Abhilfe. Er ändert nichts; `doctor --fix` führt sichere Reparaturen aus und meldet sie. `jamrelay logs --errors` zeigt die letzten Fehler.

## Umstieg von 2.1 {#migrate}

- `jamrelay config` öffnet weiterhin die geführte Bearbeitung; neu sind `config show`, `get` und `set`.
- Befehle löschen den Bildschirm nicht mehr.
- Verwaltungsbefehle geben jetzt formatierten Text aus. Skripte müssen `--json` angeben.
- Nach dem Update eines Docker-Hosts einmal das Installationsskript oben ausführen, damit der Host-Befehl zum Server passt.
