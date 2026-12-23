# Ligne de commande

Toutes les commandes commencent par `jamrelay`. Avec Docker : `docker compose exec jamrelay node dist/cli.js <command>`. Ajoutez `--json` aux commandes d’exploitation pour obtenir une sortie lisible par une machine.

| Commande                                     | Rôle                                                  |
| -------------------------------------------- | ----------------------------------------------------- |
| `setup [--yes]`                              | première configuration                                |
| `config`                                     | modifier les paramètres en toute sécurité             |
| `config validate`                            | vérifier les paramètres sans démarrer                 |
| `owner password`                             | définir le mot de passe propriétaire                  |
| `onboard`                                    | menu de gestion                                       |
| `connect provider spotify`                   | enregistrer les identifiants de l’application Spotify |
| `connect client NAME`                        | instructions pour un assistant                        |
| `connectivity`                               | configuration et vérification de l’adresse publique   |
| `start`                                      | lancer le serveur                                     |
| `status / doctor / diagnostics`              | état de santé et problèmes                            |
| `connections list`                           | comptes de musique                                    |
| `clients list / show / permissions / revoke` | les assistants et leurs accès                         |
| `tools list`                                 | outils du profil actif                                |
| `jobs list / inspect / cancel / resume`      | tâches en arrière-plan                                |
| `audit list`                                 | qui a changé quoi                                     |
| `backup create / list, restore NAME --yes`   | sauvegardes                                           |
| `upgrade check`                              | ce que ferait une mise à niveau                       |
| `update, rollback`                           | mises à jour signées                                  |
| `version, --help`                            | version et aide                                       |

`status` affiche la version de la commande et celle du serveur en cours d’exécution, le commit, la version de la base de données, les comptes de musique et la quantité d’historique d’écoute enregistrée. `doctor` vérifie les paramètres, le port, la base de données et l’adresse publique, et indique quoi faire pour chaque problème. `doctor` se termine avec un code d’erreur quand quelque chose ne va pas ; il convient donc aux scripts.
