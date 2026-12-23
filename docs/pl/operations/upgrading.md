# Przejście z 1.x

1. Zrób kopię katalogu danych lub wolumenu Dockera oraz `TOKEN_ENCRYPTION_KEY`.
2. Pobierz nową wersję (`git pull`, potem `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` niczego nie zmienia i pokazuje, co się stanie.
4. `docker compose up -d`.

Przy pierwszym starcie JamRelay robi kopię bazy, importuje logowanie Spotify z 1.0 lub 1.1 i zachowuje dostęp zatwierdzonych już asystentów.

## Co się zmieniło

| Zmiana                                                                                | Co zrobić                        |
| ------------------------------------------------------------------------------------- | -------------------------------- |
| Obsługiwane jest tylko Spotify; ustawienia innych usług są pomijane, ich dane zostają | nic                              |
| Usunięto 20 narzędzi-atrap                                                            | popraw zapisane polecenia        |
| Nadpisanie playlisty wymaga `playlist.destructive`                                    | przyznaj tam, gdzie chcesz       |
| Podłączenie Spotify wymaga zalogowania właściciela                                    | użyj `/owner/login`              |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` nie są czytane                      | użyj `mcp-oauth-clients.json`    |
| `TRUST_PROXY=true` oznacza dokładnie jedno proxy                                      | dla większej liczby podaj liczbę |

Żeby wrócić, uruchom starą wersję **i** przywróć kopię danych z kroku 1.
