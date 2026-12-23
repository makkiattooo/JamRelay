# Connecter Spotify

JamRelay utilise une application Spotify que vous créez vous-même. Cela prend deux minutes.

1. Ouvrez le [tableau de bord développeur Spotify](https://developer.spotify.com/dashboard) et choisissez **Create app** (créer une application).
2. Donnez-lui un nom, par exemple `My JamRelay`, et cochez **Web API**.
3. Ajoutez exactement cette **Redirect URI** (adresse de redirection) :
   - sur votre ordinateur : `http://127.0.0.1:5267/auth/providers/spotify/callback`
   - sur un serveur : `https://your-domain/auth/providers/spotify/callback`
4. Dans **User Management** (gestion des utilisateurs), ajoutez le compte Spotify qui écoutera.
5. Copiez le **Client ID** et le **Client secret** dans `jamrelay connect provider spotify`.

Spotify refuse `localhost` ; utilisez `127.0.0.1`. Les applications en mode développement acceptent jusqu’à cinq utilisateurs inscrits et exigent que leur propriétaire ait Premium, voir les [modes de quota de Spotify](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

## Approuver l’accès

Connectez-vous sur `/owner/login`, puis ouvrez `/auth/providers/spotify/start`. Seul le propriétaire connecté peut connecter ou remplacer un compte. Les jetons sont renouvelés automatiquement. Ne recommencez que si vous révoquez l’accès dans Spotify, si JamRelay indique qu’une autorisation est requise, ou si une fonction répond `RECONNECT_REQUIRED` parce qu’il lui faut une autorisation que vous n’avez pas encore accordée.

Le mode développement impose aussi un quota journalier par type de requête. JamRelay économise les requêtes et indique jusqu’à quand Spotify en refuse d’autres.

Pour les applications avec un quota étendu, définissez `SPOTIFY_SEARCH_PAGE_SIZE=50`.
