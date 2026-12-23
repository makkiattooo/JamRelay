# Architecture

Un seul processus Node.js : un serveur Express qui parle le Model Context Protocol (Streamable HTTP, sans état).

```text
AI assistant ──HTTPS, OAuth──▶ JamRelay ──OAuth──▶ Spotify Web API
                               │
                               ├─ permissions, safe mode, audit log
                               ├─ catalogue: matching, discographies, cache
                               ├─ taste: history, scores, preferences
                               ├─ playlists: source → operations → plan → write → verify
                               └─ SQLite + encrypted credentials
```

| Partie          | Rôle                                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `src/mcp`       | les outils, leurs profils et autorisations ; chaque appel est contrôlé ici. Ne contient aucune logique musicale                    |
| `src/catalog`   | trouve le bon enregistrement, explique son degré de confiance, lit et classe les discographies                                     |
| `src/taste`     | lit les données d’écoute en arrière-plan, calcule des scores avec leurs raisons                                                    |
| `src/playlists` | un seul moteur pour toutes les modifications. `operations` est du calcul pur, `writer` est le seul chemin qui modifie une playlist |
| `src/providers` | un modèle unique pour les titres, les albums et les playlists. Seul `src/spotify` connaît le format de Spotify                     |
| `src/db`        | base de données, migrations, tâches en arrière-plan                                                                                |

## Les décisions à connaître

- **Un plan enregistre l’ordre obtenu**, pas le souhait. Ce qui a été prévisualisé est ce qui est écrit, sinon rien ne l’est.
- **Deux identités.** Un titre est le même si son identifiant Spotify est le même ; un _enregistrement_ (_recording_) est le même si le nom, les artistes, la version et la durée concordent, ou si l’ISRC concorde. Les doublons, le fait de déjà posséder un titre et les goûts s’appuient sur l’enregistrement.
- **Rien n’échoue en silence.** Les paramètres inconnus sont refusés, les souhaits non satisfaits sont signalés, les titres ambigus reviennent avec des alternatives.
- **Pas d’assistant à l’intérieur.** JamRelay calcule ; comprendre le langage est le travail de l’assistant.

## Base de données

SQLite dans le répertoire de données. Les fichiers SQL numérotés de `db/migrations` sont exécutés dans l’ordre au démarrage, chacun dans une transaction, après une sauvegarde automatique. Une base de données plus récente que le programme est refusée. `jamrelay status` affiche la version.

## Les limites de Spotify

Les requêtes sont regroupées, mises en cache (albums 30 jours, discographies 3 jours) et retenues ensemble quand Spotify demande d’attendre. Les nouvelles applications Spotify ont un quota journalier par type de requête ; quand il est épuisé, JamRelay indique jusqu’à quand et continue, quand il le peut, avec ce qu’il sait déjà.
