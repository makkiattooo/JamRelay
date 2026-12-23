# Rozwój projektu

Potrzebujesz Node.js 22.13 lub nowszego oraz Gita.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
npm ci
cp .env.example .env     # uzupełnij aplikację Spotify i TOKEN_ENCRYPTION_KEY
npm run dev
```

Przed pull requestem przeczytaj [CONTRIBUTING.md](https://github.com/makkiattooo/JamRelay/blob/main/CONTRIBUTING.md).

## Sprawdzanie

| Polecenie              | Co robi                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ |
| `npm test`             | wszystkie testy na symulowanym Spotify; konto niepotrzebne                     |
| `npm run smoke:local`  | uruchamia prawdziwy serwer i wywołuje go przez HTTP                            |
| `npm run soak -- 2000` | tysiące wywołań; błąd lub rosnąca pamięć przerywa test                         |
| `npm run check`        | wszystko, czego wymaga wydanie: dokumentacja, format, lint, typy, testy, build |

`tests/fixtures/fake-spotify.ts` odpowiada jak Spotify, razem z limitami zapytań. Testy narzędzi przechodzą przez prawdziwą warstwę narzędzi, więc wykrywają parametr bez działania.

## Dodanie lub zmiana narzędzia

1. Zdefiniuj je w `src/mcp/tools/` przez `defineTool`; dane wejściowe są ścisłe.
2. Dodaj je z uprawnieniem do `src/mcp/tool-manifest.ts`.
3. Przetestuj każdy parametr: wynik z nim i bez niego musi się różnić.
4. `npm run docs:generate` odświeża opis narzędzi we wszystkich językach.

Narzędzie usunięte lub przemianowane dostaje wpis w `src/mcp/legacy-tools.ts`, żeby dawni klienci poznali nową nazwę.

## Zmiana bazy

`npm run db:migration:new -- <name>` tworzy kolejny plik. Nigdy nie zmieniaj pliku, który został już wydany.

## Dokumentacja

Strony istnieją po angielsku, polsku, niemiecku, hiszpańsku i francusku pod tą samą ścieżką. `npm run docs:check` zgłasza brakującą stronę lub zepsuty link, a `npm run docs:dev` pokazuje witrynę. Zmieniaj wszystkie języki razem.

## Wydanie

Zobacz [Aktualizacje i rollback](../operations/updating.md#for-maintainers).
