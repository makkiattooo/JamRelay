# Playlists

## Prévisualiser, puis appliquer

Toute modification du contenu d’une playlist se fait en deux étapes :

1. Un outil de **planification** (`plan`) calcule le résultat exact, indique ce qui sera ajouté, retiré et déplacé, et quels souhaits ne peuvent pas être satisfaits. Il n’écrit rien.
2. `apply_plan` écrit exactement ce résultat.

Un plan reste valable 24 heures et ne peut être appliqué qu’une fois. Si quelqu’un modifie la playlist entre-temps, rien n’est écrit et l’assistant doit refaire un aperçu.

Quand un plan est appliqué, JamRelay enregistre la version actuelle, n’écrit que la différence quand c’est possible (la « date d’ajout » est ainsi conservée), relit la playlist et la compare. Spotify n’a pas de transactions : un grand changement demande plusieurs requêtes. Si l’une échoue, JamRelay restaure la version enregistrée et vous prévient si la restauration a échoué elle aussi.

## Opérations

`plan_playlist_edit` exécute une liste d’opérations **dans l’ordre donné**. La suivante travaille sur le résultat de la précédente ; les dernières l’emportent donc : triez d’abord, espacez ensuite.

| Opération            | Ce qu’elle fait                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `dedupe`             | retire les doublons : le titre `exact`, le même enregistrement (`recording`) sur toute parution, ou la chanson (`song`) dans toute version |
| `remove`, `keep`     | par artiste, album, titre, version, année, durée, date d’ajout, dernière écoute ou goût                                                    |
| `limit`              | au plus tant de titres, ou telle proportion, par artiste ou par album                                                                      |
| `sort`               | par goût, titre, artiste, album, date de parution, date d’ajout, durée, dernière écoute ou nombre d’écoutes                                |
| `shuffle`            | ordre aléatoire ; le même `seed` donne le même ordre                                                                                       |
| `space`              | éloigne les titres d’un même artiste ou album, peut ne pas toucher aux premiers et derniers titres                                         |
| `move`, `move_range` | déplace les titres correspondants, ou une plage                                                                                            |
| `add`, `set`         | ajoute les titres d’une source, ou remplace tout par eux                                                                                   |
| `trim`, `extend`     | raccourcit ou complète jusqu’à une durée ou un nombre de titres                                                                            |
| `refresh`            | échange une partie de la playlist contre des titres d’une source                                                                           |

Un souhait qui ne peut pas être entièrement satisfait, par exemple un écart dans une playlist qui ne compte que deux artistes, est signalé comme non satisfait. Avec `strict`, le plan est bloqué à la place. Enregistrez les opérations que vous utilisez souvent comme **recette**.

## Sources

`add`, `set`, `extend`, `refresh` et les nouvelles playlists prennent leurs titres dans : des titres donnés, des playlists, des albums, la discographie d’un artiste, les titres enregistrés, les albums enregistrés, les titres les plus écoutés, l’historique d’écoute, les artistes préférés ou les nouvelles sorties.

## Nouvelles playlists

`plan_playlist_build` rassemble les titres des sources, retire ce que vous excluez, classe le reste, choisit dans vos limites et ordonne le résultat. L’aperçu montre combien de titres restaient à chaque étape. Les préréglages donnent un point de départ ; chaque paramètre peut être modifié :

| Préréglage     | Idée                                                                      |
| -------------- | ------------------------------------------------------------------------- |
| `daily_mix`    | 90 minutes, surtout du familier, un peu de neuf, rien d’aujourd’hui       |
| `favorites`    | ce que vous écoutez le plus                                               |
| `discovery`    | des titres dont vous n’avez aucune trace, par des artistes que vous aimez |
| `rediscover`   | des favoris que vous n’avez pas écoutés depuis 60 jours                   |
| `deep_cuts`    | des titres inconnus de vos dix artistes préférés                          |
| `new_releases` | les 60 derniers jours des artistes que vous aimez                         |

## Versions et annulation {#versions-and-undo}

JamRelay enregistre une version avant et après chacun de ses changements. Demandez à annuler le dernier changement, à revenir à n’importe quelle version enregistrée, ou à comparer une version avec la playlist d’aujourd’hui. Les fichiers locaux et les épisodes de podcast ne peuvent pas être rajoutés via Spotify ; si une version en contenait qui ont disparu, le plan le signale.

## Longues listes

L’ajout de nombreux titres s’exécute en arrière-plan. Il se termine tout seul quand chaque titre est sans ambiguïté, survit à un redémarrage et ne s’arrête pour poser une question que lorsqu’un titre est ambigu. `get_operation` montre la progression ; `manage_operation` annule ou reprend.
