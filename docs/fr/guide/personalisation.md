# Personnalisation

JamRelay classe la musique d’après ce qu’il a vu de vos écoutes. Tout reste dans la base de données de votre serveur, et chaque score est accompagné de ses raisons.

## Ce qu’il sait

| Source                                                               | Actualisée                    |
| -------------------------------------------------------------------- | ----------------------------- |
| Titres écoutés récemment                                             | environ toutes les 20 minutes |
| Titres et artistes les plus écoutés (4 semaines, 6 mois, long terme) | chaque jour                   |
| Titres et albums enregistrés, artistes suivis, vos propres playlists | chaque jour                   |
| Ce que vous avez dit aimer, ne pas aimer ou exclure                  | immédiatement                 |

Spotify renvoie jusqu’à 50 écoutes par page. JamRelay parcourt les pages suivantes (jusqu’à 25 par analyse) et vérifie leur recoupement avec les données enregistrées. La première analyse après une mise à jour tente aussi de récupérer l’historique ancien disponible. La rétention du fournisseur peut toujours empêcher un historique complet. Réglez l’intervalle avec `JAMRELAY_SYNC_MINUTES` ; `0` désactive la lecture en arrière-plan.

## Télémétrie de lecture

JamRelay mesure la progression toutes les 5 secondes pendant la lecture, moins souvent en pause ou au repos. Il enregistre le temps estimé, les sessions, les sauts et fins probables, répétitions, pauses, reprises, déplacements, changements d’appareil et lacunes. La télémétrie ne modifie pas le nombre d’écoutes Spotify. Les identifiants d’appareils sont hachés par compte ; les noms ne sont pas stockés.

Utilisez `get_listening_history` avec `view: telemetry` et éventuellement `group_by: track`, `artist`, `album`, `day`, `month`, `hour` ou `device`. `listened_ms` est une estimation, pas la durée du titre. Les événements non observés et hors connexion restent inconnus. La mesure commence à l’activation ; `JAMRELAY_TELEMETRY_SECONDS=0` la désactive, ou choisissez de 5 à 60 secondes. Les données existantes restent consultables.

## Comment un score est calculé

Un score de 0 à 1 combine les classements les plus écoutés (30 %), votre attachement à l’artiste (25 %), les écoutes enregistrées (20 %, les écoutes anciennes comptent moins, moitié moins après 90 jours), l’enregistrement (15 %) et la présence dans vos playlists (10 %). Les sources non disponibles sont écartées et font baisser la confiance indiquée plutôt que le score.

- **Familier** signifie que JamRelay a une trace du titre. **Nouveau** signifie qu’il n’en a aucune ; vous le connaissez peut-être quand même.
- Un titre, un album ou un artiste exclu n’apparaît jamais dans un classement, une nouvelle playlist ou une suggestion. Ce que vous n’aimez pas tombe très bas.
- Les artistes que vous n’avez jamais écoutés ont un score de zéro. JamRelay n’invente pas d’avis.

## Titre suivant

`smart_next` regarde le titre en cours, ce qui vient d’être écouté et ce qui est dans la file, vos goûts et les artistes que vous réunissez dans vos propres playlists. Il donne ses raisons et ne change rien tant que vous n’êtes pas d’accord.

## Ce qu’il ne peut pas savoir

Spotify ne signale pas directement les titres passés et ne donne pas aux nouvelles applications les genres, les artistes similaires ni les recommandations. JamRelay ne prétend pas les avoir. Le tempo, la tonalité et l’ambiance viennent de ReccoBeats et ne font pas partie du profil de goûts.

## Le supprimer

Retirez une préférence en le demandant. Pour tout oublier, arrêtez le serveur et supprimez la base de données, ou laissez la lecture en arrière-plan désactivée dès le départ.
