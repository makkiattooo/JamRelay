# Installer JamRelay

Une commande installe JamRelay, pose quelques questions et le démarre. Ni Git, ni compilateur, ni droits d’administrateur. Relancée plus tard, elle met à jour, répare ou vérifie simplement ce qui existe et ne crée jamais de seconde installation.

## Une commande

### Windows

Dans PowerShell :

```powershell
irm https://jamrelay.com/i | iex
```

### Linux et macOS

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

## Ce qui se passe

1. L’installateur examine le système, Node.js, Docker, les ports et les installations existantes, puis montre son plan et demande votre accord.
2. S’il manque Node.js 22.13 ou plus récent, il propose une copie privée de nodejs.org dans le dossier du programme. Rien n’est installé sans votre accord.
3. Il télécharge la dernière version stable, vérifie la signature Ed25519, la taille et le SHA-256, et ne la décompresse qu’ensuite. Les images de conteneur sont récupérées par leur digest signé.
4. L’assistant demande la langue, l’adresse, le port, le dossier de données, le mot de passe propriétaire, l’application Spotify et les préférences. Le serveur n’écoute que sur cette machine tant que vous ne le [publiez](public-access.md) pas.

La commande `jamrelay` fonctionne dans les nouveaux terminaux ; sous Windows, aussi dans le terminal actuel. Continuez avec `jamrelay onboard` ou [Connecter Spotify](spotify.md).

## Systèmes

| Système                                    | Remarques                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| Windows 10, 11                             | PowerShell 5.1 et 7 ; x64 et ARM64                                                   |
| Ubuntu, Debian, Fedora, RHEL 9, Arch Linux | glibc 2.28 ou plus récent ; x86-64 et ARM 64 bits, y compris Raspberry Pi OS 64 bits |
| macOS                                      | 13.5 ou plus récent ; Apple silicon et Intel                                         |
| Alpine (musl)                              | la copie privée de Node.js n’y fonctionne pas : installez d’abord Node.js et npm     |

## Options

Enregistrez le script pour utiliser des options. Dans PowerShell, écrivez `-Mode docker` et `-NoStart` ; `-ShowVersion` affiche la version de l’installateur.

| Option                               | Effet                                                                   |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `--mode auto`                        | Docker s’il fonctionne sous Linux, sinon Node.js (par défaut)           |
| `--mode docker`                      | dans un conteneur ; conseillé sur un serveur, redémarre avec la machine |
| `--mode native`                      | directement avec Node.js                                                |
| `--mode cli-only`                    | seulement la commande, sans serveur                                     |
| `--channel beta`, `--version 2.5.0`  | autre canal ou version précise                                          |
| `--install-dir DIR`, `--port 5300`   | autre dossier de programme ou autre port                                |
| `--no-start`, `--no-setup`           | installer sans démarrer ou sans l’assistant                             |
| `--dry-run`                          | montrer le plan, ne rien changer                                        |
| `--yes`                              | répond oui aux questions ordinaires, pour les scripts et la CI          |
| `--no-modify-path`                   | ne pas toucher aux fichiers du shell ni au `PATH`                       |
| `--verbose`, `--debug`; `--no-color` | plus de détails ; sortie sans couleurs                                  |

`--yes` ne supprime jamais de données, n’installe pas Docker et n’élève pas les droits. Sans Docker, le serveur ne redémarre pas seul avec la machine ; utilisez Docker ou votre gestionnaire de services.

## Mettre à jour, réparer, revenir en arrière

| But                | Windows                             | Partout                    |
| ------------------ | ----------------------------------- | -------------------------- |
| mettre à jour      | `irm https://jamrelay.com/u \| iex` | `jamrelay update`          |
| revenir en arrière | `irm https://jamrelay.com/r \| iex` | `jamrelay rollback`        |
| réparer            | `.\install.ps1 -Repair`             | `bash install.sh --repair` |

Toutes utilisent le même [mécanisme de mise à jour](../operations/updating.md), avec sauvegarde et retour automatique. Une réparation remet les fichiers du programme de la version installée et garde données et réglages.

## Sans internet

Sur une machine connectée, téléchargez dans un dossier l’installateur, `manifest.json`, `manifest.json.sig` et `jamrelay-<version>.tgz` d’une même version. Signature et sommes sont aussi vérifiées hors ligne. Cela fonctionne avec les versions postérieures à 2.4.0, dont le paquet contient ses dépendances. Si Node.js manque sur la cible, ajoutez l’archive indiquée par l’installateur ; le mode Docker exige une image déjà chargée.

```bash
bash install.sh --offline .
```

## Vérifier avant d’exécuter

`irm … | iex` exécute un script que vous n’avez pas vu. L’installateur vérifie tout ce qu’il télécharge, mais rien ne vérifie l’installateur : à cet instant, vous faites confiance à HTTPS, jamrelay.com et GitHub. Pour vous en passer, téléchargez-le, vérifiez-le et lisez-le d’abord. Le manifeste signé de chaque version après 2.4.0 contient le SHA-256 des installateurs. Avec OpenSSL 3 (sous Windows dans Git Bash) :

```bash
base=https://github.com/makkiattooo/JamRelay/releases/latest/download
curl -fsSLO "$base/install.sh" -O "$base/manifest.json" -O "$base/manifest.json.sig"
printf '%s\n' '-----BEGIN PUBLIC KEY-----' 'MCowBQYDK2VwAyEA0Ei3V2mImgaDoqB+eekxMNp+zXdhID85PKYRG/yP5eI=' '-----END PUBLIC KEY-----' > key.pem
openssl base64 -d -A -in manifest.json.sig -out manifest.sig
openssl pkeyutl -verify -pubin -inkey key.pem -rawin -in manifest.json -sigfile manifest.sig
grep "$(openssl dgst -sha256 -r install.sh | cut -d ' ' -f 1)" manifest.json
```

Continuez seulement après `Signature Verified Successfully` et une ligne avec votre somme ; aucune ligne signifie que le fichier a été modifié. Pour Windows, utilisez `install.ps1` au lieu de `install.sh`, puis `powershell -ExecutionPolicy Bypass -File install.ps1`.

## Désinstaller

```bash
curl -fsSL https://jamrelay.com/uninstall.sh -o uninstall.sh && bash uninstall.sh
```

```powershell
irm https://jamrelay.com/uninstall.ps1 -OutFile uninstall.ps1; powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

Supprime le programme et la commande. Réglages, données, sauvegardes et volume Docker restent et servent à une nouvelle installation. Node.js et Docker ne sont jamais supprimés. Pour effacer aussi les données, ajoutez `--purge` (`-Purge`) ; la question est posée à part, et les scripts ont aussi besoin de `--confirm-purge`.

## Installation manuelle

Avec Git et Docker Compose, vous pouvez lancer JamRelay depuis une copie du dépôt, par exemple pour le modifier. Utilisez alors la forme `docker compose` des commandes de cette documentation.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
docker compose run --rm -it jamrelay setup
docker compose run --rm -it jamrelay connect provider spotify
docker compose up -d --wait
```
