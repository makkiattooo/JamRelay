# Aktualizacje i rollback

`jamrelay update` instaluje **opublikowane wydania z GitHuba**, które mają manifest podpisany kluczem wydań JamRelay. Nie buduje z `main` i nigdy nie aktualizuje się sam.

| Polecenie                        | Działanie                                       |
| -------------------------------- | ----------------------------------------------- |
| `jamrelay update --check`        | czy jest nowsze wydanie?                        |
| `jamrelay update --dry-run`      | sprawdza też zgodność i miejsce na dysku        |
| `jamrelay update`                | pokazuje zmiany, pyta, instaluje                |
| `jamrelay update --channel beta` | uwzględnia wersje testowe                       |
| `jamrelay update history`        | co się działo na tej maszynie                   |
| `jamrelay rollback`              | cofa ostatnią aktualizację lub kończy przerwaną |

Zanim cokolwiek podmieni, pobiera i weryfikuje wydanie, zatrzymuje serwer, robi kopię danych i próbuje migracji bazy na kopii. Jeśli nowa wersja nie jest zdrowa, wraca stara. `jamrelay rollback --restore-data` przywraca też kopię danych; późniejsze zmiany przepadają.

## Docker

Uruchamiaj na **hoście**, nie w kontenerze; JamRelay nie dostaje dostępu do Dockera.

Polecenie przygotowuje [instalator](../guide/installation.md). Jeśli wdrożenie powstało bez niego, uruchom instalator raz na hoście: znajdzie kontener i doda pasujące polecenie. Starszy sposób nadal działa (Node.js 22.13 lub nowszy):

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<wersja>
jamrelay update register --docker
```

Zanim obraz zostanie opublikowany, zbuduj polecenie ze źródeł: `npm ci && npm run build && npm link`. Po aktualizacji nie używaj `docker compose up --build`, bo zbuduje stare źródła na wydaniu.

## Wydania bez podpisu

2.0.0 i starsze nie mają podpisanego manifestu i tą drogą ich nie zainstalujesz. Zobacz [Przejście na nową wersję](upgrading.md).

## Dla utrzymującego projekt {#for-maintainers}

Wypchnij tag `v<wersja>` zgodny z `package.json`. Workflow testuje, buduje obraz i paczkę i tworzy **szkic**. Na komputerze z kluczem:

```bash
git checkout v<wersja> && npm ci && npm run release:sign -- v<wersja>
```

Sprawdź i opublikuj szkic. Raz ustaw pakiet kontenera jako publiczny. Zaszyfrowaną kopię klucza zrobisz przez `npm run release:backup-key -- <katalog>`.
