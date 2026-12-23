# Sécurité et vos données

## Qui peut faire quoi

- **Propriétaire** : vous. Vous vous connectez avec le mot de passe propriétaire pour approuver les assistants et connecter Spotify.
- **Assistant** : uniquement les autorisations que vous avez approuvées. Modifier ou supprimer des données exige des autorisations distinctes.
- **Tous les autres** : ne voient que le contrôle de santé et les pages de connexion.

## Ce qui est stocké

| Données                                                                                            | Emplacement                 | Protection                        |
| -------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------- |
| Jetons Spotify                                                                                     | `provider-credentials.json` | AES-256-GCM avec votre clé        |
| Jetons des assistants                                                                              | `mcp-oauth.json`            | seulement des empreintes (hashes) |
| Historique d’écoute, données de goûts, préférences, versions de playlists, tâches, journal d’audit | `jamrelay.db`               | permissions de fichiers           |

Rien n’est envoyé ailleurs qu’à Spotify et, si vous activez la recherche de mises à jour, à GitHub. Supprimez le répertoire de données et révoquez l’application dans votre compte Spotify pour tout effacer.

## Limites

Les titres et les descriptions des playlists et des morceaux viennent d’autres personnes. JamRelay en retire les caractères invisibles et les raccourcit, mais votre assistant les lit quand même : laissez les autorisations destructrices désactivées sauf si vous en avez besoin. Un grand changement demande plusieurs requêtes ; si le processus s’arrête en cours de route, revenez à la version enregistrée avant ce changement.

Signalez les vulnérabilités en privé, comme décrit dans [SECURITY.md](https://github.com/makkiattooo/JamRelay/blob/main/SECURITY.md).
