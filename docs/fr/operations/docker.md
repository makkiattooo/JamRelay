# Docker et paramètres

Le fichier Compose lance un seul conteneur avec un système de fichiers en lecture seule et sans privilèges supplémentaires. Tout ce qui doit survivre se trouve dans le volume `jamrelay_data` : paramètres, base de données, identifiants chiffrés.

```bash
docker compose up -d --wait          # démarrer
docker compose logs --tail 50 jamrelay
docker compose restart jamrelay      # appliquer les paramètres modifiés
docker compose stop jamrelay
docker compose exec jamrelay node dist/cli.js status
```

::: danger
`docker compose down -v` supprime le volume avec toutes vos données.
:::

## Port et adresse

Définissez ces variables avant `docker compose up` :

| Variable                | Valeur par défaut | Signification                                                   |
| ----------------------- | ----------------- | --------------------------------------------------------------- |
| `JAMRELAY_PORT`         | `5267`            | port sur votre ordinateur                                       |
| `JAMRELAY_BIND_ADDRESS` | `127.0.0.1`       | n’y touchez pas, sauf si un proxy sur un autre hôte en a besoin |
| `JAMRELAY_VOLUME_NAME`  | `jamrelay_data`   | nom du volume                                                   |

## Modifier un paramètre

```bash
docker compose run --rm -it jamrelay config
docker compose run --rm jamrelay config validate
docker compose restart jamrelay
```

Les paramètres que la plupart des gens modifient :

| Paramètre               | Effet                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `PUBLIC_BASE_URL`       | l’adresse utilisée par les assistants et Spotify                                               |
| `JAMRELAY_TOOLSET`      | quels outils sont proposés : `essential`, `all` ou un [profil](../reference/tools.md#profiles) |
| `JAMRELAY_SAFE_MODE`    | `true` désactive toute modification                                                            |
| `JAMRELAY_SYNC_MINUTES` | fréquence de lecture de l’historique d’écoute, `0` pour jamais                                 |

Tous sont décrits dans [Variables d’environnement](../reference/environment.md).

## Image prête à l’emploi

Les versions sont publiées sous `ghcr.io/makkiattooo/jamrelay:<version>` pour x86-64 et ARM64. Fixez une version ; ne suivez pas `main`.
