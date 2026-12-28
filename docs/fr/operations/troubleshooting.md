# Dépannage

Commencez par `jamrelay doctor` et `jamrelay status` ; avec Docker, également `docker compose logs --tail 50 jamrelay`.

| Vous voyez                                                              | Signification et solution                                                                                                                |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| « redirect URI mismatch » de Spotify                                    | l’adresse dans l’application Spotify doit être égale à `PUBLIC_BASE_URL` suivi de `/auth/providers/spotify/callback`                     |
| `OWNER_AUTH_REQUIRED`                                                   | connectez-vous d’abord sur `/owner/login`, à la même adresse que celle de la redirection                                                 |
| `MUSIC_ACCOUNT_AUTH_REQUIRED`                                           | approuvez de nouveau l’accès à Spotify                                                                                                   |
| `PERMISSION_NOT_GRANTED`                                                | `jamrelay clients permissions set <client-id>`                                                                                           |
| `RATE_LIMIT_EXCEEDED`                                                   | limite de Spotify ; attendez le temps indiqué                                                                                            |
| `QUOTA_EXCEEDED`                                                        | le quota journalier de votre application Spotify pour ce type de requête est épuisé ; le message indique jusqu’à quand                   |
| `RECONNECT_REQUIRED`                                                    | une nouvelle autorisation est nécessaire : ouvrez de nouveau `/auth/providers/spotify/start`                                             |
| `TOOL_REPLACED`                                                         | l’assistant utilise une ancienne liste d’outils ; [reconnectez-le](upgrading.md#reconnect-your-assistant)                                |
| `PLAYLIST_CHANGED`                                                      | la playlist a changé après l’aperçu ; rien n’a été écrit, refaites un aperçu                                                             |
| Le profil de goûts ou l’historique est vide                             | attendez la première lecture en arrière-plan, ou demandez d’actualiser le profil de goûts ; `jamrelay status` montre la dernière lecture |
| `NETWORK_ERROR`                                                         | le serveur ne peut pas joindre Spotify ; vérifiez le réseau et le DNS                                                                    |
| `SAFE_MODE`                                                             | les modifications sont désactivées par `JAMRELAY_SAFE_MODE`                                                                              |
| `ORIGIN_NOT_ALLOWED`                                                    | ajoutez l’origine de l’application web à `MCP_ALLOWED_ORIGINS`                                                                           |
| Erreur Cloudflare 1033                                                  | l’adresse pointe vers un tunnel qui ne tourne pas ou n’existe plus                                                                       |
| L’assistant voit peu d’outils                                           | définissez `JAMRELAY_TOOLSET=all` et reconnectez                                                                                         |
| « A previous update did not finish » (mise à jour précédente inachevée) | `jamrelay rollback`                                                                                                                      |
| « jamrelay » introuvable après l’installation                           | ouvrez un nouveau terminal ou exécutez la ligne `export PATH` affichée par l’installateur                                                |
| L’installation est endommagée                                           | lancez l’installateur avec `--repair` (`-Repair`) ; données et réglages sont conservés                                                   |
| « Un autre installateur JamRelay est déjà en cours »                    | attendez qu’il finisse ; après un plantage, relancez simplement l’installateur                                                           |
| Le port 5267 est utilisé par un autre programme                         | `bash install.sh --port 5300` (`-Port 5300`)                                                                                             |

## Réglages et langue

Les variables d’environnement (par exemple le fichier `.env` de Docker Compose) sont prioritaires sur le fichier enregistré `jamrelay.env`. Une installation configurée uniquement ainsi est complète : `jamrelay setup` et `jamrelay config` proposent le diagnostic, les réglages actuels, le menu de gestion et le mot de passe propriétaire, sans demander d’identifiants.

La ligne de commande parle anglais, polonais, allemand, français et espagnol. Elle utilise `JAMRELAY_LANGUAGE` de l’environnement, puis la valeur enregistrée, puis la langue du terminal. Pour changer : `jamrelay config set JAMRELAY_LANGUAGE fr`. La sortie `--json` reste en anglais.

## Lire jamrelay doctor

Les erreurs empêchent le fonctionnement. Les avertissements le laissent fonctionner mais demandent de l’attention. Les lignes `·` sont des informations, comme un fournisseur facultatif ou une autorisation Spotify non accordée. Pour l’accorder : `jamrelay connect provider spotify`, choisissez les identifiants enregistrés et ouvrez le lien ; la connexion actuelle continue de fonctionner jusqu’à l’accord.

Signalez les problèmes sur [GitHub](https://github.com/makkiattooo/JamRelay/issues). Ne collez jamais de secrets ni de jetons.
