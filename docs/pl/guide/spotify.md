# Połącz Spotify

JamRelay korzysta z aplikacji Spotify, którą tworzysz dla siebie. To dwie minuty.

1. Otwórz [panel deweloperski Spotify](https://developer.spotify.com/dashboard) i wybierz **Create app**.
2. Nazwij ją, np. `Moje JamRelay`, i zaznacz **Web API**.
3. Dodaj dokładnie taki **Redirect URI**:
   - na swoim komputerze: `http://127.0.0.1:5267/auth/providers/spotify/callback`
   - na serwerze: `https://twoja-domena/auth/providers/spotify/callback`
4. W **User Management** dodaj konto Spotify, które będzie słuchać.
5. Przepisz **Client ID** i **Client secret** do `jamrelay connect provider spotify`.

Spotify nie przyjmuje `localhost`; użyj `127.0.0.1`. Aplikacja w trybie deweloperskim pozwala na maksymalnie pięciu wpisanych użytkowników i wymaga Premium u właściciela, zobacz [tryby limitów Spotify](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

## Zatwierdź dostęp

Zaloguj się na `/owner/login`, potem otwórz `/auth/providers/spotify/start`. Konto może podłączyć lub podmienić tylko zalogowany właściciel. Tokeny odnawiają się same. Powtórz to tylko po cofnięciu dostępu w Spotify, gdy JamRelay zgłosi potrzebę autoryzacji albo gdy funkcja odpowie `RECONNECT_REQUIRED`, bo potrzebuje uprawnienia, którego jeszcze nie ma.

Tryb deweloperski ma też dzienny limit dla każdego rodzaju zapytań. JamRelay oszczędza zapytania i mówi, do kiedy Spotify odrzuca kolejne.

Dla aplikacji z rozszerzonym limitem ustaw `SPOTIFY_SEARCH_PAGE_SIZE=50`.
