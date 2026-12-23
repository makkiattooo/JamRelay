# Connect Spotify

JamRelay uses a Spotify app that you create for yourself. It takes two minutes.

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and choose **Create app**.
2. Name it, for example `My JamRelay`, and tick **Web API**.
3. Add this **Redirect URI** exactly:
   - on your computer: `http://127.0.0.1:5267/auth/providers/spotify/callback`
   - on a server: `https://your-domain/auth/providers/spotify/callback`
4. In **User Management**, add the Spotify account that will listen.
5. Copy the **Client ID** and **Client secret** into `jamrelay connect provider spotify`.

Spotify rejects `localhost`; use `127.0.0.1`. Apps in development mode allow up to five listed users and require the owner to have Premium, see [Spotify quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

## Approve access

Sign in at `/owner/login`, then open `/auth/providers/spotify/start`. Only the signed-in owner can connect or replace an account. Tokens are renewed automatically. Do this again only if you revoke access in Spotify, JamRelay reports that authorization is required, or a feature answers `RECONNECT_REQUIRED` because it needs a permission you have not granted yet.

Development mode also has a daily allowance per kind of request. JamRelay saves requests, and says until when Spotify refuses more.

For apps with extended quota set `SPOTIFY_SEARCH_PAGE_SIZE=50`.
