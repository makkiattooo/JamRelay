# Guide de mise à niveau

## De 2.0 à 2.1

```bash
jamrelay update
```

Ou, dans une copie du dépôt avec Docker : sauvegardez, `git pull`, `docker compose build`, `docker compose up -d --wait`.

La base de données est migrée au premier démarrage, après une sauvegarde automatique. La connexion Spotify, les assistants approuvés, les paramètres, les versions enregistrées, les recettes et l’historique des changements sont conservés. L’historique d’écoute commence à se remplir à partir de ce moment.

### Reconnecter votre assistant {#reconnect-your-assistant}

La version 2.1 remplace 96 outils par 43. Les assistants gardent une copie de l’ancienne liste, actualisez-la donc :

- **ChatGPT** : ouvrez les paramètres de l’application et actualisez ses outils, ou supprimez-la puis ajoutez-la.
- **Claude** : déconnectez puis reconnectez le connecteur.
- **Claude Code**, Cursor, VS Code : redémarrez.

Un appel à un ancien outil ne change rien et répond avec le nom du nouveau. La [liste complète](../reference/tools.md#old-tool-names) se trouve dans la référence des outils.

### Ce qui change d’autre

| Changement                                                                                                                        | Que faire                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Les modifications d’une playlist sont prévisualisées avec `plan_…` et écrites avec `apply_plan`                                   | mettez à jour les prompts enregistrés qui nomment des outils ou `dry_run` |
| Les paramètres inconnus sont refusés au lieu d’être ignorés                                                                       | corrigez-les ; le message nomme le paramètre                              |
| Les réponses sont courtes ; demandez `detail: "full"` là où c’est proposé                                                         | adaptez les scripts qui lisent les anciens champs                         |
| Les assistants limités à des outils choisis n’obtiennent un nouvel outil que si tous les anciens qu’il remplace étaient autorisés | vérifiez avec `jamrelay clients list`                                     |
| Les artistes suivis et les images de couverture demandent deux nouvelles autorisations Spotify                                    | facultatif : ouvrez de nouveau `/auth/providers/spotify/start`            |
| `trim`, `dedupe` et les opérations semblables font désormais ce que disent leurs options                                          | regardez l’aperçu ; les résultats peuvent différer de 2.0                 |

Pour revenir en arrière, utilisez `jamrelay rollback --restore-data` : la version 2.0 ne peut pas lire une base de données 2.1. Les changements faits depuis la mise à jour sont perdus dans JamRelay, pas dans Spotify.

## Depuis 1.x

1. Sauvegardez le répertoire de données ou le volume Docker, ainsi que `TOKEN_ENCRYPTION_KEY`.
2. Récupérez la nouvelle version (`git pull`, puis `docker compose build`).
3. `docker compose run --rm jamrelay upgrade check` ne change rien et liste ce qui va se passer.
4. `docker compose up -d`, puis suivez les étapes pour la 2.1 ci-dessus.

Au premier démarrage, JamRelay sauvegarde la base de données, importe une connexion Spotify enregistrée par la version 1.0 ou 1.1 et conserve l’accès des assistants déjà approuvés.

| Changement depuis 1.x                                                                                                  | Que faire                           |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Seul Spotify est pris en charge ; les paramètres des autres services sont ignorés et leurs données stockées conservées | rien                                |
| Écraser une playlist exige `playlist.destructive`                                                                      | accordez-la là où vous le souhaitez |
| La connexion de Spotify exige que le propriétaire soit connecté                                                        | utilisez `/owner/login`             |
| `MCP_OAUTH_CLIENT_ID`, `_SECRET`, `_REDIRECT_URI` ne sont pas lus                                                      | utilisez `mcp-oauth-clients.json`   |
| `TRUST_PROXY=true` signifie exactement un proxy                                                                        | indiquez un nombre pour davantage   |

Pour revenir en arrière, lancez l’ancienne version **et** restaurez la copie des données de l’étape 1.
