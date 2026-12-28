# Mettre à jour et revenir en arrière

`jamrelay update` installe des **versions publiées sur GitHub** accompagnées d’un manifeste signé avec la clé de publication de JamRelay. La commande ne compile jamais à partir de `main` et ne lance jamais de mise à jour d’elle-même.

| Commande                         | Effet                                                                 |
| -------------------------------- | --------------------------------------------------------------------- |
| `jamrelay update --check`        | existe-t-il une version plus récente ?                                |
| `jamrelay update --dry-run`      | vérifie aussi la compatibilité et l’espace disque                     |
| `jamrelay update`                | montre les changements, demande confirmation, installe                |
| `jamrelay update --channel beta` | inclut les préversions                                                |
| `jamrelay update history`        | ce qui s’est passé sur cette machine                                  |
| `jamrelay rollback`              | annule la dernière mise à jour ou termine une mise à jour interrompue |

Avant de remplacer quoi que ce soit, la commande télécharge et vérifie la version, arrête le serveur, sauvegarde les données et essaie la migration de la base sur une copie. Si la nouvelle version n’est pas en bon état, l’ancienne est relancée. `jamrelay rollback --restore-data` restaure aussi la copie des données ; les changements faits depuis sont perdus.

## Docker

Exécutez la commande **sur la machine hôte**, pas dans le conteneur ; JamRelay n’a jamais accès au socket Docker.

L’[installateur](../guide/installation.md) met cette commande en place. Pour un déploiement fait sans lui, lancez-le une fois sur l’hôte : il trouve le conteneur et ajoute la commande correspondante. L’ancienne méthode reste valable (Node.js 22.13 ou plus récent) :

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
jamrelay update register --docker
```

Tant qu’aucune image n’est publiée, construisez la commande à partir d’une copie du dépôt : `npm ci && npm run build && npm link`. Après une mise à jour, n’exécutez pas `docker compose up --build` ; cela reconstruirait d’anciennes sources par-dessus la version installée.

## Versions sans signature

Les versions 2.0.0 et antérieures n’ont pas de manifeste signé et ne peuvent pas être installées de cette façon. Suivez le [guide de mise à niveau](upgrading.md).

## Pour les mainteneurs {#for-maintainers}

Poussez un tag `v<version>` correspondant à `package.json`. Le workflow teste, construit l’image multiplateforme et le paquet, puis crée un **brouillon** (**draft**). Sur la machine qui détient la clé de signature :

```bash
git checkout v<version> && npm ci && npm run release:sign -- v<version>
```

Relisez et publiez le brouillon. Rendez le paquet du conteneur public une fois, sinon les hôtes ne pourront pas le télécharger. Conservez une copie chiffrée de la clé avec `npm run release:backup-key -- <directory>`.
