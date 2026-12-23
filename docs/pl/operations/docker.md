# Docker i ustawienia

Plik Compose uruchamia jeden kontener z systemem plików tylko do odczytu i bez dodatkowych uprawnień. Wszystko, co musi przetrwać, jest w wolumenie `jamrelay_data`: ustawienia, baza i zaszyfrowane dane logowania.

```bash
docker compose up -d --wait          # start
docker compose logs --tail 50 jamrelay
docker compose restart jamrelay      # zastosuj zmienione ustawienia
docker compose stop jamrelay
docker compose exec jamrelay node dist/cli.js status
```

::: danger
`docker compose down -v` usuwa wolumen ze wszystkimi danymi.
:::

## Port i adres

Ustaw przed `docker compose up`:

| Zmienna                 | Domyślnie       | Znaczenie                                                |
| ----------------------- | --------------- | -------------------------------------------------------- |
| `JAMRELAY_PORT`         | `5267`          | port na Twoim komputerze                                 |
| `JAMRELAY_BIND_ADDRESS` | `127.0.0.1`     | zostaw, chyba że potrzebuje tego proxy na innej maszynie |
| `JAMRELAY_VOLUME_NAME`  | `jamrelay_data` | nazwa wolumenu                                           |

## Zmiana ustawienia

```bash
docker compose run --rm -it jamrelay config
docker compose run --rm jamrelay config validate
docker compose restart jamrelay
```

Ustawienia, które zmienia się najczęściej:

| Ustawienie              | Działanie                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `PUBLIC_BASE_URL`       | adres, którego używają asystenci i Spotify                                                        |
| `JAMRELAY_TOOLSET`      | jakie narzędzia są dostępne: `essential`, `all` lub inny [profil](../reference/tools.md#profiles) |
| `JAMRELAY_SAFE_MODE`    | `true` wyłącza wszystkie zmiany                                                                   |
| `JAMRELAY_SYNC_MINUTES` | jak często czytać historię słuchania, `0` oznacza nigdy                                           |

Wszystkie opisuje strona [Zmienne środowiskowe](../reference/environment.md).

## Gotowy obraz

Wydania są publikowane jako `ghcr.io/makkiattooo/jamrelay:<version>` dla x86-64 i ARM64. Wskaż konkretną wersję, nie podążaj za `main`.
