# Backup i przywracanie

Kopia zawiera bazę, zaszyfrowane dane Spotify i zgody dla asystentów. **Nie zawiera** `TOKEN_ENCRYPTION_KEY` ani pliku ustawień: trzymaj je osobno, inaczej danych logowania nie da się odczytać.

```bash
docker compose exec jamrelay node dist/cli.js backup create
docker compose exec jamrelay node dist/cli.js backup list
```

Przywracanie przy zatrzymanym serwerze:

```bash
docker compose stop jamrelay
docker compose run --rm jamrelay restore <nazwa> --yes
docker compose up -d
```

Bez Dockera: `jamrelay backup create`, `jamrelay backup list`, `jamrelay restore <nazwa> --yes`. Zastępowany stan jest najpierw zapisywany, a przed każdą migracją bazy kopia powstaje automatycznie.

`jamrelay backup verify <nazwa>` sprawdza, czy kopię da się przywrócić, a `jamrelay restore <nazwa> --dry-run` pokazuje, co przywracanie by zastąpiło. Na serwerze z Dockerem i komendą `jamrelay` polecenie `jamrelay restore <nazwa>` pyta o zgodę, zatrzymuje serwer, przywraca i uruchamia go ponownie.

## Odzyskaj playlistę

Poproś asystenta, żeby _cofnął ostatnią zmianę tej playlisty_ albo _pokazał jej zapisane wersje_. Zobacz [Wersje i cofanie](../guide/playlists.md#versions-and-undo).
