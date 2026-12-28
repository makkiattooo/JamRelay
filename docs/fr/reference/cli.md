# Ligne de commande

Chaque commande commence par `jamrelay`. La page est générée à partir de la liste utilisée par le programme et correspond donc à `jamrelay --help`.

## Installation et configuration {#setup}

| Commande                        | Rôle                                             | Options |
| ------------------------------- | ------------------------------------------------ | ------- |
| `jamrelay setup`                | Installer ou vérifier l’installation (répétable) | `--yes` |
| `jamrelay config`               | Modification guidée (comme `config edit`)        |         |
| `jamrelay config show`          | Tous les réglages ; secrets masqués              |         |
| `jamrelay config get KEY`       | Afficher un réglage                              |         |
| `jamrelay config set KEY VALUE` | Modifier un réglage après validation             |         |
| `jamrelay config edit`          | Modification guidée                              |         |
| `jamrelay config validate`      | Vérifier la configuration                        |         |
| `jamrelay owner password`       | Définir le mot de passe propriétaire             |         |
| `jamrelay onboard`              | Menu de gestion                                  |         |
| `jamrelay connectivity`         | Configurer ou tester l’accès public              |         |

## Service et diagnostic {#service}

| Commande                      | Rôle                                            | Options                                                 |
| ----------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| `jamrelay start`              | Démarrer le serveur                             |                                                         |
| `jamrelay stop`               | Arrêter le serveur                              |                                                         |
| `jamrelay restart`            | Redémarrer et attendre que tout soit prêt       |                                                         |
| `jamrelay status`             | Vue d’ensemble                                  |                                                         |
| `jamrelay health`             | Le serveur est-il prêt ? Code 0 ou 1            |                                                         |
| `jamrelay logs`               | Journaux du serveur                             | `--tail …` `--since …` `--follow` `--errors` `--grep …` |
| `jamrelay doctor`             | Trouver les problèmes ; `--fix` répare les sûrs | `--fix`                                                 |
| `jamrelay diagnostics`        | Détails de l’état                               |                                                         |
| `jamrelay audit list [COUNT]` | Modifications récentes des clients              |                                                         |
| `jamrelay jobs list`          | Tâches de fond                                  |                                                         |
| `jamrelay jobs inspect ID`    | Une tâche                                       |                                                         |
| `jamrelay jobs cancel ID`     | Annuler une tâche                               |                                                         |
| `jamrelay jobs resume ID`     | Reprendre une tâche                             |                                                         |

## Services musicaux et clients MCP {#connections}

| Commande                                | Rôle                                    | Options                                         |
| --------------------------------------- | --------------------------------------- | ----------------------------------------------- |
| `jamrelay connect provider spotify`     | Connecter ou réautoriser Spotify        |                                                 |
| `jamrelay connect client NAME`          | Instructions pour ChatGPT, Claude, etc. | `--verify`                                      |
| `jamrelay connections list`             | Comptes connectés                       |                                                 |
| `jamrelay connections inspect [ID]`     | Autorisations et quotas                 |                                                 |
| `jamrelay clients list`                 | Clients MCP enregistrés                 |                                                 |
| `jamrelay clients show ID`              | Un client                               |                                                 |
| `jamrelay clients permissions [set] ID` | Droits d’un client                      | `--permissions …` `--connections …` `--tools …` |
| `jamrelay clients policy [set]`         | Droits par défaut                       | `--permissions …` `--tools …`                   |
| `jamrelay clients revoke ID`            | Retirer l’accès                         |                                                 |
| `jamrelay tools list`                   | Outils MCP proposés                     |                                                 |

## Mises à jour {#updates}

| Commande                                          | Rôle                                            | Options                                                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `jamrelay update`                                 | Installer la dernière version (avec sauvegarde) | `--check` `--dry-run` `--channel …` `--version …` `--docker` `--npm` `--source` `--stop …` `--start …` `--health …` `--refresh` `--offline` |
| `jamrelay update history`                         | Historique des mises à jour                     |                                                                                                                                             |
| `jamrelay update register`                        | Indiquer l’installation à gérer                 | `--docker` `--npm` `--source` `--stop …` `--start …` `--health …`                                                                           |
| `jamrelay update channel [stable\|beta\|nightly]` | Canal de version                                |                                                                                                                                             |
| `jamrelay rollback`                               | Revenir à la version précédente                 | `--restore-data`                                                                                                                            |
| `jamrelay upgrade check`                          | Migrations en attente                           |                                                                                                                                             |

## Sauvegardes et données {#data}

| Commande                                                                     | Rôle                                            | Options                       |
| ---------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------- |
| `jamrelay backup create`                                                     | Sauvegarder base et identifiants                |                               |
| `jamrelay backup list`                                                       | Liste des sauvegardes                           |                               |
| `jamrelay backup inspect NAME`                                               | Contenu d’une sauvegarde                        |                               |
| `jamrelay backup verify [NAME]`                                              | Vérifier qu’une sauvegarde est restaurable      |                               |
| `jamrelay restore NAME`                                                      | Restaurer depuis une sauvegarde                 | `--dry-run`                   |
| `jamrelay history analytics [ACCOUNT] [GROUP] [DAYS] [ZONE] [SOURCE] [SORT]` | Statistiques locales et classements             |                               |
| `jamrelay history import ACCOUNT FILE`                                       | Importer localement l’historique Spotify étendu | `--dry-run` `--authoritative` |
| `jamrelay history status`                                                    | Historique d’écoute                             |                               |
| `jamrelay cache status`                                                      | Données en cache                                |                               |

## Informations {#information}

| Commande                                          | Rôle                      | Options                                          |
| ------------------------------------------------- | ------------------------- | ------------------------------------------------ |
| `jamrelay info`                                   | Détails de l’installation |                                                  |
| `jamrelay version`                                | Version                   |                                                  |
| `jamrelay changelog`                              | Notes de version          | `--latest` `--version …` `--refresh` `--offline` |
| `jamrelay notices [read\|dismiss ID]`             | Annonces du projet        | `--all` `--refresh` `--offline`                  |
| `jamrelay notifications status\|enable\|disable`  | Avis de mise à jour       |                                                  |
| `jamrelay completion bash\|zsh\|fish\|powershell` | Complétion du shell       |                                                  |
| `jamrelay help [COMMAND]`                         | Aide d’une commande       |                                                  |

## Options communes {#global}

`--help`, `--json` (résultat lisible par machine sur stdout), `--quiet` (erreurs seules), `--verbose`, `--debug` (trace en cas d’échec), `--no-color`, `--yes` (confirme d’avance).

## Sur un hôte Docker {#host}

Installez la commande une fois (Node.js 22.13+ sur l’hôte). Elle gère `start`, `stop`, `restart`, `logs`, `status`, `doctor` et `update`, et exécute le reste dans le conteneur. La réinstaller la répare.

```bash
bash scripts/install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
```

Si le shell répond `command not found`, la commande n’est pas installée ou son dossier manque dans `PATH` ; l’installateur indique où il l’a placée. Sans JamRelay existant, `jamrelay setup` crée un déploiement Docker.

## Installation {#running-setup}

`jamrelay setup` reconnaît une installation neuve, inachevée, défectueuse ou fonctionnelle. Cette dernière n’est modifiée que sur votre choix. `Esc` revient d’une étape, `Ctrl+C` annule sans rien enregistrer. En automatisation, utilisez `jamrelay setup --yes` avec des variables d’environnement.

## Codes de sortie et scripts {#codes}

`0` succès, `1` échec ou serveur défaillant, `2` commande ou option erronée, `130` annulé. Les résultats vont sur stdout, la progression et les erreurs sur stderr. Sans terminal, aucune question : ajoutez `--yes` quand une confirmation est requise.

## En cas de problème {#diagnose}

`jamrelay doctor` vérifie réglages, fichiers, base, serveur, adresse publique, Spotify et sauvegardes, et indique quoi faire. Il ne modifie rien ; `doctor --fix` applique des réparations sûres et les signale. `jamrelay logs --errors` affiche les erreurs récentes.

## Depuis la 2.1 {#migrate}

- `jamrelay config` ouvre toujours la modification guidée ; `config show`, `get` et `set` sont nouveaux.
- Les commandes n’effacent plus l’écran.
- Les commandes d’administration affichent désormais du texte mis en forme. Les scripts doivent passer `--json`.
- Après la mise à jour d’un hôte Docker, relancez une fois l’installateur ci-dessus pour aligner la commande sur le serveur.
