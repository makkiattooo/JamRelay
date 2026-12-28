# JamRelay installieren

Ein Befehl installiert JamRelay, stellt einige Fragen und startet den Server. Git, Compiler oder Administratorrechte sind nicht nötig. Später erneut ausgeführt, aktualisiert, repariert oder prüft er das Vorhandene und legt nie eine zweite Installation an.

## Ein Befehl

### Windows

In PowerShell:

```powershell
irm https://jamrelay.com/i | iex
```

### Linux und macOS

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

## Was passiert

1. Der Installer prüft System, Node.js, Docker, Ports und vorhandene Installationen, zeigt dann seinen Plan und fragt nach.
2. Fehlt Node.js 22.13 oder neuer, bietet er eine private Kopie von nodejs.org im Programmverzeichnis an. Ohne Zustimmung wird nichts installiert.
3. Er lädt die neueste stabile Version, prüft Ed25519-Signatur, Größe und SHA-256 und entpackt erst danach. Container-Images werden über ihren signierten Digest geladen.
4. Der Assistent fragt nach Sprache, Adresse, Port, Datenverzeichnis, Inhaberpasswort, Spotify-App und Einstellungen. Der Server ist nur auf diesem Rechner erreichbar, bis du ihn [veröffentlichst](public-access.md).

Der Befehl `jamrelay` steht in neuen Terminals bereit; unter Windows auch im aktuellen. Weiter mit `jamrelay onboard` oder [Spotify verbinden](spotify.md).

## Systeme

| System                                     | Hinweise                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| Windows 10, 11                             | PowerShell 5.1 und 7; x64 und ARM64                                             |
| Ubuntu, Debian, Fedora, RHEL 9, Arch Linux | glibc 2.28 oder neuer; x86-64 und 64-Bit-ARM, auch Raspberry Pi OS 64-Bit       |
| macOS                                      | 13.5 oder neuer; Apple Silicon und Intel                                        |
| Alpine (musl)                              | die private Node.js-Kopie läuft hier nicht: zuerst Node.js und npm installieren |

## Optionen

Für Optionen das Skript speichern. In PowerShell schreibt man `-Mode docker` und `-NoStart`; `-ShowVersion` zeigt die Version des Installers.

| Option                               | Wirkung                                                                 |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `--mode auto`                        | Docker, wenn es unter Linux läuft, sonst Node.js (Standard)             |
| `--mode docker`                      | im Container; empfohlen auf Servern, startet nach einem Neustart wieder |
| `--mode native`                      | direkt mit Node.js                                                      |
| `--mode cli-only`                    | nur der Befehl, kein Server                                             |
| `--channel beta`, `--version 2.5.0`  | anderer Kanal oder eine bestimmte Version                               |
| `--install-dir DIR`, `--port 5300`   | anderes Programmverzeichnis oder anderer Port                           |
| `--no-start`, `--no-setup`           | ohne Start oder ohne Assistent installieren                             |
| `--dry-run`                          | Plan zeigen, nichts ändern                                              |
| `--yes`                              | beantwortet gewöhnliche Fragen mit Ja, für Skripte und CI               |
| `--no-modify-path`                   | Shell-Dateien und `PATH` nicht anfassen                                 |
| `--verbose`, `--debug`; `--no-color` | mehr Details; Ausgabe ohne Farben                                       |

`--yes` löscht nie Daten, installiert kein Docker und erhöht keine Rechte. Ohne Docker startet der Server nach einem Neustart nicht von selbst; dafür Docker oder einen Dienstmanager verwenden.

## Aktualisieren, reparieren, zurückkehren

| Ziel          | Windows                             | Überall                    |
| ------------- | ----------------------------------- | -------------------------- |
| aktualisieren | `irm https://jamrelay.com/u \| iex` | `jamrelay update`          |
| zurückkehren  | `irm https://jamrelay.com/r \| iex` | `jamrelay rollback`        |
| reparieren    | `.\install.ps1 -Repair`             | `bash install.sh --repair` |

Alle nutzen denselben [Update-Mechanismus](../operations/updating.md) mit Sicherung und automatischer Rückkehr. Eine Reparatur stellt die Programmdateien der installierten Version wieder her; Daten und Einstellungen bleiben.

## Ohne Internet

Auf einem Rechner mit Internet Installer, `manifest.json`, `manifest.json.sig` und `jamrelay-<version>.tgz` einer Version in einen Ordner laden. Signatur und Prüfsummen werden auch offline geprüft. Das geht mit Versionen nach 2.4.0, deren Paket seine Abhängigkeiten enthält. Fehlt Node.js auf dem Zielrechner, das vom Installer genannte Archiv dazulegen; der Docker-Modus braucht ein bereits geladenes Image.

```bash
bash install.sh --offline .
```

## Vor dem Ausführen prüfen

`irm … | iex` führt ein Skript aus, das du nicht gesehen hast. Der Installer prüft alles, was er lädt, aber niemand prüft den Installer selbst: In diesem Moment vertraust du HTTPS, jamrelay.com und GitHub. Wer das nicht möchte, lädt, prüft und liest ihn zuerst. Das signierte Manifest jeder Version nach 2.4.0 enthält die SHA-256 der Installer. Mit OpenSSL 3 (unter Windows in Git Bash):

```bash
base=https://github.com/makkiattooo/JamRelay/releases/latest/download
curl -fsSLO "$base/install.sh" -O "$base/manifest.json" -O "$base/manifest.json.sig"
printf '%s\n' '-----BEGIN PUBLIC KEY-----' 'MCowBQYDK2VwAyEA0Ei3V2mImgaDoqB+eekxMNp+zXdhID85PKYRG/yP5eI=' '-----END PUBLIC KEY-----' > key.pem
openssl base64 -d -A -in manifest.json.sig -out manifest.sig
openssl pkeyutl -verify -pubin -inkey key.pem -rawin -in manifest.json -sigfile manifest.sig
grep "$(openssl dgst -sha256 -r install.sh | cut -d ' ' -f 1)" manifest.json
```

Nur nach `Signature Verified Successfully` und einer Zeile mit deiner Prüfsumme fortfahren; keine Zeile heißt, die Datei wurde verändert. Für Windows `install.ps1` statt `install.sh` verwenden, danach `powershell -ExecutionPolicy Bypass -File install.ps1`.

## Deinstallieren

```bash
curl -fsSL https://jamrelay.com/uninstall.sh -o uninstall.sh && bash uninstall.sh
```

```powershell
irm https://jamrelay.com/uninstall.ps1 -OutFile uninstall.ps1; powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

Entfernt Programm und Befehl. Einstellungen, Daten, Sicherungen und das Docker-Volume bleiben und werden bei einer neuen Installation wieder verwendet. Node.js und Docker werden nie entfernt. Mit `--purge` (`-Purge`) werden auch die Daten gelöscht; das wird extra gefragt, Skripte brauchen zusätzlich `--confirm-purge`.

## Manuelle Installation

Mit Git und Docker Compose läuft JamRelay auch aus einem Checkout, etwa um es zu ändern. Dann gilt die `docker compose`-Form der Befehle in dieser Dokumentation.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
docker compose run --rm -it jamrelay setup
docker compose run --rm -it jamrelay connect provider spotify
docker compose up -d --wait
```
