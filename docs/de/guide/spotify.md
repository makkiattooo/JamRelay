# Spotify verbinden

JamRelay nutzt eine Spotify-App, die du für dich selbst erstellst. Das dauert zwei Minuten.

1. Öffne das [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) und wähle **Create app**.
2. Gib ihr einen Namen, zum Beispiel `My JamRelay`, und hake **Web API** an.
3. Füge genau diese **Redirect URI** (Weiterleitungsadresse) hinzu:
   - auf deinem Computer: `http://127.0.0.1:5267/auth/providers/spotify/callback`
   - auf einem Server: `https://your-domain/auth/providers/spotify/callback`
4. Füge unter **User Management** das Spotify-Konto hinzu, das Musik hören wird.
5. Trage **Client ID** und **Client secret** in `jamrelay connect provider spotify` ein.

Spotify lehnt `localhost` ab; verwende `127.0.0.1`. Apps im Entwicklungsmodus erlauben bis zu fünf eingetragene Nutzer und verlangen, dass der Inhaber Premium hat, siehe [Spotify quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

## Zugriff erlauben

Melde dich unter `/owner/login` an und öffne dann `/auth/providers/spotify/start`. Nur der angemeldete Inhaber kann ein Konto verbinden oder ersetzen. Tokens werden automatisch erneuert. Wiederhole das nur, wenn du den Zugriff in Spotify widerrufst, wenn JamRelay meldet, dass eine Autorisierung nötig ist, oder wenn eine Funktion mit `RECONNECT_REQUIRED` antwortet, weil sie eine Berechtigung braucht, die du noch nicht erteilt hast.

Der Entwicklungsmodus hat außerdem ein Tageskontingent pro Art von Anfrage. JamRelay spart Anfragen und sagt, bis wann Spotify weitere ablehnt.

Für Apps mit erweitertem Kontingent setze `SPOTIFY_SEARCH_PAGE_SIZE=50`.
