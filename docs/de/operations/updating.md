# Aktualisieren und zurücksetzen

`jamrelay update` installiert **veröffentlichte GitHub-Releases**, die ein mit dem JamRelay-Release-Schlüssel signiertes Manifest enthalten. Es baut nie aus `main` und aktualisiert nie von selbst.

| Befehl                           | Wirkung                                                                     |
| -------------------------------- | --------------------------------------------------------------------------- |
| `jamrelay update --check`        | gibt es ein neueres Release?                                                |
| `jamrelay update --dry-run`      | prüft zusätzlich Kompatibilität und Speicherplatz                           |
| `jamrelay update`                | Änderungen zeigen, nachfragen, installieren                                 |
| `jamrelay update --channel beta` | Vorabversionen einbeziehen                                                  |
| `jamrelay update history`        | was auf diesem Rechner passiert ist                                         |
| `jamrelay rollback`              | das letzte Update rückgängig machen oder ein unterbrochenes zu Ende bringen |

Bevor etwas ersetzt wird, lädt es das Release herunter und überprüft es, stoppt den Server, sichert die Daten und testet die Datenbankmigration an einer Kopie. Ist die neue Version nicht funktionsfähig, wird die alte wieder gestartet. `jamrelay rollback --restore-data` stellt zusätzlich die Datenkopie wieder her; seitdem gemachte Änderungen gehen verloren.

## Docker

Führe den Befehl **auf dem Host** aus, nicht im Container; JamRelay bekommt nie den Docker-Socket.

Den Befehl richtet der [Installer](../guide/installation.md) ein. Für ein Deployment ohne ihn den Installer einmal auf dem Host ausführen: Er findet den Container und ergänzt den passenden Befehl. Der ältere Weg geht weiterhin (Node.js 22.13 oder neuer):

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
jamrelay update register --docker
```

Solange noch kein Image veröffentlicht ist, baue den Befehl aus einem Checkout: `npm ci && npm run build && npm link`. Führe nach dem Aktualisieren nicht `docker compose up --build` aus; das würde alte Quellen über das Release bauen.

## Releases ohne Signatur

2.0.0 und ältere Releases haben kein signiertes Manifest und können so nicht installiert werden. Folge der [Upgrade-Anleitung](upgrading.md).

## Für Maintainer {#for-maintainers}

Pushe ein Tag `v<version>`, das zu `package.json` passt. Der Workflow testet, baut das Multi-Plattform-Image und das Paket und erstellt einen **Entwurf** (draft). Auf dem Rechner mit dem Signaturschlüssel:

```bash
git checkout v<version> && npm ci && npm run release:sign -- v<version>
```

Prüfe den Entwurf und veröffentliche ihn. Mache das Container-Paket einmalig öffentlich, sonst können Hosts es nicht ziehen. Bewahre eine verschlüsselte Kopie des Schlüssels auf mit `npm run release:backup-key -- <directory>`.
