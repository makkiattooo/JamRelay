# Conectar Spotify

JamRelay usa una aplicación de Spotify que creas para ti. Se tarda dos minutos.

1. Abre el [panel de desarrolladores de Spotify](https://developer.spotify.com/dashboard) y elige **Create app**.
2. Ponle un nombre, por ejemplo `My JamRelay`, y marca **Web API**.
3. Añade exactamente esta **Redirect URI** (URI de redirección):
   - en tu ordenador: `http://127.0.0.1:5267/auth/providers/spotify/callback`
   - en un servidor: `https://your-domain/auth/providers/spotify/callback`
4. En **User Management**, añade la cuenta de Spotify que va a escuchar.
5. Copia el **Client ID** y el **Client secret** en `jamrelay connect provider spotify`.

Spotify rechaza `localhost`; usa `127.0.0.1`. Las aplicaciones en modo de desarrollo permiten hasta cinco usuarios en la lista y exigen que el propietario tenga Premium, consulta los [modos de cuota de Spotify](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

## Aprobar el acceso

Inicia sesión en `/owner/login` y después abre `/auth/providers/spotify/start`. Solo el propietario con la sesión iniciada puede conectar o sustituir una cuenta. Los tokens se renuevan automáticamente. Repite esto solo si revocas el acceso en Spotify, si JamRelay indica que se requiere autorización o si una función responde `RECONNECT_REQUIRED` porque necesita un permiso que aún no has concedido.

El modo de desarrollo también tiene un límite diario por cada tipo de petición. JamRelay ahorra peticiones e indica hasta cuándo cuando Spotify rechaza más.

Para aplicaciones con cuota ampliada, define `SPOTIFY_SEARCH_PAGE_SIZE=50`.
