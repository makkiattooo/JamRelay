# One-command installers

## Parts

| File                          | Role                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `install/src/install.sh`      | first stage for Linux and macOS: options, finds Node.js or downloads the pinned one, starts the bootstrap  |
| `install/src/install.ps1`     | the same for Windows, and the only place that edits the user `PATH` in the registry                        |
| `install/src/bootstrap.mjs`   | second stage, shared: detection, signature and checksum checks, program files, launcher, repair, uninstall |
| `install/src/messages.json`   | translations (pl, de, fr, es) of every message in the bootstrap                                            |
| `scripts/build-installers.ts` | embeds the bootstrap, trusted keys and Node.js hashes; writes four scripts to `dist-release/`              |
| `install/{i,u,r}.txt`         | PowerShell loaders behind `/i`, `/u` and `/r`                                                              |

The installer places files and delegates the rest: `jamrelay setup` configures, `jamrelay update` and `jamrelay rollback` change versions, `jamrelay restart` runs the server. The built scripts are byte for byte reproducible from a tag, so `npm run release:sign` can compare the draft with its own build.

To move to a newer Node.js, change version and hashes in `scripts/build-installers.ts` from `https://nodejs.org/dist/v<version>/SHASUMS256.txt`.

## Tests

| Command                                                                 | What it proves                                                                                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npx vitest run tests/installer.test.ts`                                | all paths and refusals with a stand-in program; `JAMRELAY_TEST_SHELL=pwsh` for PowerShell 7                       |
| `node --import tsx scripts/e2e-installer.ts native`                     | real package, update engine and server: install, update, rollback, repair, uninstall, reinstall, purge            |
| `node --import tsx scripts/e2e-installer.ts docker`                     | the same with Compose; needs `docker run -d -p 127.0.0.1:5000:5000 registry:2` and no JamRelay on the Docker host |
| `node --import tsx scripts/e2e-distributions.ts [--platform P] [image]` | `install.sh` in clean distribution containers, with Node.js from nodejs.org                                       |

Every test has its own home directory, key, release server and registry key. Test settings are compiled into test builds; the published scripts have no switch for another key or address.

## Public addresses on Cloudflare

| Path                                                             | Target                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `/i`, `/u`, `/r`                                                 | `raw.githubusercontent.com/makkiattooo/JamRelay/main/install/<name>.txt` |
| `/install.sh`, `/install.ps1`, `/uninstall.sh`, `/uninstall.ps1` | `github.com/makkiattooo/JamRelay/releases/latest/download/<name>`        |

Nothing here is applied automatically. Do it in this order, because each step needs the one before:

1. Publish a signed release that contains the four scripts. 2.4.0 does not.
2. Merge `install/*.txt` to `main`.
3. In the Cloudflare dashboard open **jamrelay.com → Rules → Redirect Rules** and create the two rules of [`install/cloudflare/redirect-rules.json`](https://github.com/makkiattooo/JamRelay/blob/main/install/cloudflare/redirect-rules.json): choose a custom filter expression, a **dynamic** target with the given expression, status 302, query string not preserved.
4. Move both rules **above** the existing rule that sends every address to the repository. The first matching redirect wins.
5. Check:

```bash
for path in i u r install.sh install.ps1 uninstall.sh uninstall.ps1; do
  curl -sS -o /dev/null -w "$path %{http_code} %{redirect_url}\n" "https://jamrelay.com/$path"
done
curl -fsSL https://jamrelay.com/install.sh | head -3
```

DNS records stay as they are; the host only has to be proxied (orange cloud), as it is now. With the API, add each rule with `POST /zones/{zone}/rulesets/{ruleset}/rules` and `"position": {"index": 1}`. Do not `PUT` the file to the `http_request_dynamic_redirect` entry point: that replaces every existing redirect rule. To undo, delete the two rules.

Whoever controls the domain or the repository controls the first script; protect both accounts with two-factor sign-in.
