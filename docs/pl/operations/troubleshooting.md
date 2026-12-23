# Rozwiązywanie problemów

Zacznij od `jamrelay doctor` i `jamrelay status`; w Dockerze także `docker compose logs --tail 50 jamrelay`.

| Widzisz                            | Znaczenie i rozwiązanie                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| Spotify: „redirect URI mismatch”   | URI w aplikacji Spotify musi być równy `PUBLIC_BASE_URL` + `/auth/providers/spotify/callback` |
| `OWNER_AUTH_REQUIRED`              | najpierw zaloguj się na `/owner/login`, pod tym samym adresem co redirect URI                 |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`      | zatwierdź ponownie dostęp do Spotify                                                          |
| `PERMISSION_NOT_GRANTED`           | `jamrelay clients permissions set <id-klienta>`                                               |
| `RATE_LIMIT_EXCEEDED`              | limit Spotify; poczekaj podany czas                                                           |
| `NETWORK_ERROR`                    | serwer nie łączy się ze Spotify; sprawdź sieć i DNS                                           |
| `SAFE_MODE`                        | zmiany wyłącza `JAMRELAY_SAFE_MODE`                                                           |
| `ORIGIN_NOT_ALLOWED`               | dodaj origin aplikacji webowej do `MCP_ALLOWED_ORIGINS`                                       |
| Błąd Cloudflare 1033               | adres wskazuje tunel, który nie działa lub już nie istnieje                                   |
| Asystent widzi mało narzędzi       | ustaw `JAMRELAY_TOOLSET=all` i połącz ponownie                                                |
| „A previous update did not finish” | `jamrelay rollback`                                                                           |

Problemy zgłaszaj na [GitHubie](https://github.com/makkiattooo/JamRelay/issues). Nie wklejaj sekretów ani tokenów.
