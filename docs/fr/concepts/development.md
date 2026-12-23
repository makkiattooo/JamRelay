# Développement

Il vous faut Node.js 22.13 ou plus récent et Git.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
npm ci
cp .env.example .env     # renseignez l’application Spotify et TOKEN_ENCRYPTION_KEY
npm run dev
```

Lisez [CONTRIBUTING.md](https://github.com/makkiattooo/JamRelay/blob/main/CONTRIBUTING.md) avant de proposer une pull request.

## Vérifications

| Commande               | Ce qu’elle fait                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `npm test`             | tous les tests, avec un Spotify simulé ; aucun compte nécessaire                          |
| `npm run smoke:local`  | démarre le vrai serveur et l’appelle en HTTP                                              |
| `npm run soak -- 2000` | des milliers d’appels ; échoue en cas d’erreurs ou de mémoire qui grossit                 |
| `npm run check`        | tout ce qu’exige une publication : documentation, format, lint, types, tests, compilation |

`tests/fixtures/fake-spotify.ts` répond comme Spotify, y compris avec ses limites par requête. Les tests des outils passent par la vraie couche d’outils ; ils remarquent donc quand un paramètre n’a aucun effet.

## Ajouter ou modifier un outil

1. Définissez-le dans `src/mcp/tools/` avec `defineTool` ; les objets d’entrée sont stricts.
2. Ajoutez-le avec son autorisation dans `src/mcp/tool-manifest.ts`.
3. Testez chaque paramètre : le résultat doit différer avec et sans lui.
4. `npm run docs:generate` réécrit la référence des outils dans toutes les langues.

Un outil renommé ou supprimé reçoit une entrée dans `src/mcp/legacy-tools.ts`, pour que les anciens appelants apprennent le nouveau nom.

## Modifier la base de données

`npm run db:migration:new -- <name>` crée le fichier suivant. Ne modifiez jamais un fichier qui a été publié.

## Documentation

Les pages existent en anglais, polonais, allemand, espagnol et français sous le même chemin. `npm run docs:check` échoue quand l’une manque ou qu’un lien est cassé ; `npm run docs:dev` affiche le site. Modifiez toutes les langues ensemble.

## Publication

Voir [Mettre à jour et revenir en arrière](../operations/updating.md#for-maintainers).
