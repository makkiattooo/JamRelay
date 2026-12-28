# Install JamRelay

One command installs JamRelay, asks a few questions and starts it. No Git, compiler or administrator rights are needed. Run the same command again later: it updates, repairs or just checks what is there and never creates a second installation.

## One command

### Windows

In PowerShell:

```powershell
irm https://jamrelay.com/i | iex
```

### Linux and macOS

```bash
curl -fsSL https://jamrelay.com/install.sh -o install.sh && bash install.sh
```

## What happens

1. The installer looks at the system, Node.js, Docker, ports and existing installations, then shows its plan and asks.
2. If Node.js 22.13 or later is missing, it offers a private copy from nodejs.org inside the program directory. Nothing is installed without your consent.
3. It downloads the newest stable release, checks the Ed25519 signature, size and SHA-256, and only then unpacks it. Container images are fetched by their signed digest.
4. The setup wizard asks for the language, address, port, data folder, owner password, Spotify app and preferences. The server listens only on this computer until you [publish it](public-access.md).

The `jamrelay` command works in new terminals; the Windows command also adds it to the current one. Continue with `jamrelay onboard` or [Connect Spotify](spotify.md).

## Systems

| System                                     | Notes                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| Windows 10, 11                             | PowerShell 5.1 and 7; x64 and ARM64                                          |
| Ubuntu, Debian, Fedora, RHEL 9, Arch Linux | glibc 2.28 or later; x86-64 and 64-bit ARM, including Raspberry Pi OS 64-bit |
| macOS                                      | 13.5 or later; Apple silicon and Intel                                       |
| Alpine (musl)                              | not supported by the private Node.js copy: install Node.js and npm first     |

## Options

Save the script to use options. In PowerShell write them as `-Mode docker` and `-NoStart`; `-ShowVersion` shows the version of the installer.

| Option                               | Effect                                                                |
| ------------------------------------ | --------------------------------------------------------------------- |
| `--mode auto`                        | choose Docker if it works on Linux, otherwise Node.js (default)       |
| `--mode docker`                      | run in a container; preferred on servers, starts again after a reboot |
| `--mode native`                      | run directly with Node.js                                             |
| `--mode cli-only`                    | only the command, no server                                           |
| `--channel beta`, `--version 2.5.0`  | another release channel or an exact release                           |
| `--install-dir DIR`, `--port 5300`   | another program directory or port                                     |
| `--no-start`, `--no-setup`           | install without starting or without the wizard                        |
| `--dry-run`                          | show the plan, change nothing                                         |
| `--yes`                              | answer yes to ordinary questions, for scripts and CI                  |
| `--no-modify-path`                   | leave shell files and `PATH` alone                                    |
| `--verbose`, `--debug`; `--no-color` | more detail; plain output                                             |

`--yes` never deletes data, installs Docker or raises privileges. Without Docker, a native server does not start by itself after a reboot; use Docker or your service manager for that.

## Update, repair and roll back

| Goal      | Windows                             | Everywhere                 |
| --------- | ----------------------------------- | -------------------------- |
| update    | `irm https://jamrelay.com/u \| iex` | `jamrelay update`          |
| roll back | `irm https://jamrelay.com/r \| iex` | `jamrelay rollback`        |
| repair    | `.\install.ps1 -Repair`             | `bash install.sh --repair` |

All of them use the same [update mechanism](../operations/updating.md) with a backup and automatic rollback. A repair puts the program files of the installed version back and keeps data and settings.

## Without internet

On a connected computer download the installer, `manifest.json`, `manifest.json.sig` and `jamrelay-<version>.tgz` of one release into a folder. Signature and checksums are verified offline too. This works for releases after 2.4.0, whose package contains its dependencies. If the target has no Node.js, add the archive the installer names; Docker mode needs the image to be loaded already.

```bash
bash install.sh --offline .
```

## Check before you run

`irm … | iex` runs a script you have not seen. The installer verifies everything it downloads, but nothing verifies the installer itself: you trust HTTPS, jamrelay.com and GitHub at that moment. To remove that trust, download, verify and read it first. The signed manifest of each release after 2.4.0 lists the SHA-256 of its installers. With OpenSSL 3 (on Windows in Git Bash):

```bash
base=https://github.com/makkiattooo/JamRelay/releases/latest/download
curl -fsSLO "$base/install.sh" -O "$base/manifest.json" -O "$base/manifest.json.sig"
printf '%s\n' '-----BEGIN PUBLIC KEY-----' 'MCowBQYDK2VwAyEA0Ei3V2mImgaDoqB+eekxMNp+zXdhID85PKYRG/yP5eI=' '-----END PUBLIC KEY-----' > key.pem
openssl base64 -d -A -in manifest.json.sig -out manifest.sig
openssl pkeyutl -verify -pubin -inkey key.pem -rawin -in manifest.json -sigfile manifest.sig
grep "$(openssl dgst -sha256 -r install.sh | cut -d ' ' -f 1)" manifest.json
```

Continue only after `Signature Verified Successfully` and one line with your checksum; no line means the file was changed. For Windows use `install.ps1` in place of `install.sh`, then `powershell -ExecutionPolicy Bypass -File install.ps1`.

## Uninstall

```bash
curl -fsSL https://jamrelay.com/uninstall.sh -o uninstall.sh && bash uninstall.sh
```

```powershell
irm https://jamrelay.com/uninstall.ps1 -OutFile uninstall.ps1; powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

This removes the program and the command. Settings, data, backups and the Docker volume stay, and a later installation uses them again. Node.js and Docker are never removed. To delete the data too, add `--purge` (`-Purge`); it asks separately, and scripts also need `--confirm-purge`.

## Manual installation

With Git and Docker Compose you can run JamRelay from a checkout, for example to change it. Then use the `docker compose` form of the commands in this documentation.

```bash
git clone https://github.com/makkiattooo/JamRelay.git
cd JamRelay
docker compose run --rm -it jamrelay setup
docker compose run --rm -it jamrelay connect provider spotify
docker compose up -d --wait
```
