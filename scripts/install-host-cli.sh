#!/usr/bin/env bash
# Installs or repairs the jamrelay command on a Docker host by copying the program out of a
# JamRelay image. It does not touch the running deployment. Needs Docker and Node.js >= 22.13.
# Usage: install-host-cli.sh ghcr.io/makkiattooo/jamrelay:<version>
# As root it installs for the whole system, otherwise for the current user.
set -euo pipefail
image=${1:?usage: install-host-cli.sh IMAGE}
if [ "$(id -u)" -eq 0 ]; then
  root=yes
  home=${JAMRELAY_CLI_HOME:-/usr/local/lib/jamrelay/cli}
  bin=${JAMRELAY_BIN_DIR:-/usr/local/bin}
  completion=/etc/bash_completion.d
else
  root=no
  home=${JAMRELAY_CLI_HOME:-$HOME/.local/share/jamrelay/cli}
  bin=${JAMRELAY_BIN_DIR:-$HOME/.local/bin}
  completion=$HOME/.local/share/bash-completion/completions
fi

command -v docker >/dev/null || { echo 'Docker is required.' >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null || {
  echo 'Node.js 22.13 or newer is required on the host.' >&2
  exit 1
}

echo "Copying JamRelay from $image"
container=$(docker create "$image")
trap 'docker rm "$container" >/dev/null' EXIT
rm -rf "$home.new"
mkdir -p "$(dirname "$home")" "$bin"
docker cp "$container:/app" "$home.new"
rm -rf "$home"
mv "$home.new" "$home"

sed -e "s|@HOME@|$home|" -e "s|@ROOT@|$root|" "$home/scripts/host/jamrelay" >"$bin/jamrelay.new"
chmod 755 "$bin/jamrelay.new"
mv "$bin/jamrelay.new" "$bin/jamrelay"
if mkdir -p "$completion" 2>/dev/null; then
  node "$home/dist/cli.js" completion bash >"$completion/jamrelay" || true
fi

echo "Installed $bin/jamrelay ($(node "$home/dist/cli.js" --version))."
case ":$PATH:" in
  *":$bin:"*) echo 'If the shell still cannot find it, open a new shell or run: hash -r' ;;
  *) echo "Add $bin to your PATH, for example: export PATH=\"$bin:\$PATH\"" ;;
esac
echo 'Next: jamrelay status'
