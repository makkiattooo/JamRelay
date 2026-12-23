# Entwicklung

Du brauchst Node.js 22.13 oder neuer und Git.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
npm ci
cp .env.example .env     # Spotify-App und TOKEN_ENCRYPTION_KEY eintragen
npm run dev
```

Lies [CONTRIBUTING.md](https://github.com/makkiattooo/JamRelay/blob/main/CONTRIBUTING.md), bevor du einen Pull Request stellst.

## Prüfungen

| Befehl                 | Was er tut                                                              |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm test`             | alle Tests, gegen ein simuliertes Spotify; kein Konto nötig             |
| `npm run smoke:local`  | startet den echten Server und ruft ihn über HTTP auf                    |
| `npm run soak -- 2000` | Tausende Aufrufe; schlägt bei Fehlern oder wachsendem Speicher fehl     |
| `npm run check`        | alles, was das Release braucht: Doku, Format, Lint, Typen, Tests, Build |

`tests/fixtures/fake-spotify.ts` antwortet wie Spotify, einschließlich seiner Limits pro Anfrage. Tool-Tests laufen durch die echte Tool-Schicht, sodass sie bemerken, wenn ein Parameter keine Wirkung hat.

## Ein Tool hinzufügen oder ändern

1. Definiere es in `src/mcp/tools/` mit `defineTool`; Eingabeobjekte sind strikt.
2. Trage es mit seiner Berechtigung in `src/mcp/tool-manifest.ts` ein.
3. Teste jeden Parameter: Das Ergebnis muss sich mit und ohne ihn unterscheiden.
4. `npm run docs:generate` schreibt die Tool-Referenz in allen Sprachen neu.

Ein umbenanntes oder entferntes Tool bekommt einen Eintrag in `src/mcp/legacy-tools.ts`, damit alte Aufrufer den neuen Namen erfahren.

## Die Datenbank ändern

`npm run db:migration:new -- <name>` erstellt die nächste Datei. Ändere nie eine, die schon veröffentlicht wurde.

## Dokumentation

Die Seiten gibt es auf Englisch, Polnisch, Deutsch, Spanisch und Französisch unter demselben Pfad. `npm run docs:check` schlägt fehl, wenn eine fehlt oder ein Link kaputt ist; `npm run docs:dev` zeigt die Website. Ändere alle Sprachen zusammen.

## Release

Siehe [Aktualisieren und zurücksetzen](../operations/updating.md#for-maintainers).
