# Przejście na nową wersję

## Z 2.0 na 2.1

```bash
jamrelay update
```

Albo w katalogu z repozytorium i Dockerem: zrób kopię, `git pull`, `docker compose build`, `docker compose up -d --wait`.

Baza jest migrowana przy pierwszym starcie, po automatycznej kopii. Logowanie Spotify, zatwierdzeni asystenci, ustawienia, zapisane wersje, przepisy i historia zmian zostają. Historia słuchania zaczyna się zapełniać od tej chwili.

### Połącz asystenta ponownie {#reconnect-your-assistant}

Wersja 2.1 zastępuje 96 narzędzi zestawem 43. Asystenci pamiętają starą listę, więc trzeba ją odświeżyć:

- **ChatGPT**: otwórz ustawienia aplikacji i odśwież narzędzia albo usuń ją i dodaj ponownie.
- **Claude**: rozłącz i połącz konektor.
- **Claude Code**, Cursor, VS Code: uruchom ponownie.

Wywołanie dawnego narzędzia niczego nie zmienia, a odpowiedź podaje nazwę nowego. [Pełna lista](../reference/tools.md#old-tool-names) jest w opisie narzędzi.

### Co jeszcze się różni

| Zmiana                                                                                                | Co zrobić                                                           |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Zmiany playlist mają podgląd `plan_…`, a zapisuje je `apply_plan`                                     | popraw zapisane polecenia, które wymieniają narzędzia lub `dry_run` |
| Nieznane parametry są odrzucane, a nie pomijane                                                       | popraw je; komunikat podaje nazwę parametru                         |
| Odpowiedzi są krótkie; `detail: "full"` daje więcej tam, gdzie jest dostępne                          | dostosuj skrypty, które czytają dawne pola                          |
| Asystent z listą wybranych narzędzi dostaje nowe tylko wtedy, gdy miał wszystkie, które ono zastępuje | sprawdź przez `jamrelay clients list`                               |
| Obserwowani artyści i okładki wymagają dwóch nowych uprawnień Spotify                                 | opcjonalnie otwórz ponownie `/auth/providers/spotify/start`         |
| `trim`, `dedupe` i podobne robią teraz to, co mówią ich opcje                                         | sprawdź podgląd; wynik może być inny niż w 2.0                      |

Aby wrócić, użyj `jamrelay rollback --restore-data`: wersja 2.0 nie odczyta bazy z 2.1. Zmiany od aktualizacji przepadną w JamRelay, ale nie w Spotify.

## Z 1.x

1. Zrób kopię katalogu danych lub wolumenu Dockera oraz `TOKEN_ENCRYPTION_KEY`.
2. Pobierz nową wersję (`git pull`, potem `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` niczego nie zmienia i wypisuje, co się stanie.
4. `docker compose up -d`, a potem kroki dla 2.1 opisane wyżej.

Przy pierwszym starcie JamRelay robi kopię bazy, importuje logowanie Spotify zapisane przez 1.0 lub 1.1 i zachowuje dostęp zatwierdzonych asystentów.

| Zmiana od 1.x                                                                                    | Co zrobić                           |
| ------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Obsługiwany jest tylko Spotify; ustawienia innych usług są pomijane, a ich zapisane dane zostają | nic                                 |
| Nadpisanie playlisty wymaga `playlist.destructive`                                               | nadaj tam, gdzie chcesz             |
| Połączenie Spotify wymaga zalogowania właściciela                                                | użyj `/owner/login`                 |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` nie są czytane                                 | użyj `mcp-oauth-clients.json`       |
| `TRUST_PROXY=true` oznacza dokładnie jedno proxy                                                 | ustaw liczbę, jeśli jest ich więcej |

Aby wrócić, uruchom starą wersję **i** przywróć kopię danych z kroku 1.
