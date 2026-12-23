# Sauvegarde et restauration

Une sauvegarde contient la base de données, les identifiants Spotify chiffrés et les approbations des assistants. Elle ne contient **pas** `TOKEN_ENCRYPTION_KEY` ni votre fichier de paramètres : conservez-en une copie à part, sinon les identifiants ne pourront pas être lus.

```bash
docker compose exec jamrelay node dist/cli.js backup create
docker compose exec jamrelay node dist/cli.js backup list
```

Restaurez avec le serveur arrêté :

```bash
docker compose stop jamrelay
docker compose run --rm jamrelay restore <name> --yes
docker compose up -d
```

Sans Docker, les commandes sont `jamrelay backup create`, `jamrelay backup list` et `jamrelay restore <name> --yes`. L’état remplacé est d’abord enregistré, et une sauvegarde est faite automatiquement avant chaque migration de la base de données.

`jamrelay backup verify <nom>` vérifie qu’une sauvegarde peut être restaurée et `jamrelay restore <nom> --dry-run` montre ce qui serait remplacé. Sur un hôte Docker avec la commande `jamrelay`, `jamrelay restore <nom>` demande confirmation, arrête le serveur, restaure puis le redémarre.

## Récupérer une playlist

Demandez à votre assistant d’_annuler le dernier changement de cette playlist_ ou de _montrer ses versions enregistrées_. Voir [Versions et annulation](../guide/playlists.md#versions-and-undo).
