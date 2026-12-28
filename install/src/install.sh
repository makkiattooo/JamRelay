#!/usr/bin/env bash
# JamRelay installer for Linux and macOS (release @@VERSION@@).
# Source, documentation and how to verify this file: https://github.com/makkiattooo/JamRelay
#
# This first stage only finds Node.js or downloads a private copy whose SHA-256 is written
# below. The second stage, embedded at the end, verifies the signed release and installs it.
set -euo pipefail

ACTION='@@ACTION@@'
NODE_VERSION='@@NODE_VERSION@@'
NODE_URL='@@NODE_URL@@'
node_sha256() {
  case "$1" in
@@NODE_SHA_SH@@
    *) return 1 ;;
  esac
}

usage() {
  cat <<'USAGE'
JamRelay installer

Usage: bash install.sh [options]

Without options: installs JamRelay, or updates, repairs or just checks what is there.

  --mode MODE          auto (default), docker, native, cli-only, repair, offline
  --channel CHANNEL    stable (default), beta, nightly
  --version VERSION    install this release; without a value show the installer version
  --install-dir DIR    program directory
  --port PORT          server port (default 5267)
  --offline DIR        use signed release files from DIR instead of GitHub
  --update             update an existing installation
  --rollback           return to the release before the last update (--restore-data: and its data)
  --repair             put program files back; data and settings are kept
  --uninstall          remove JamRelay, keep data (--purge: also delete the data)
  --no-start           do not start the server
  --no-setup           do not run the setup wizard
  --no-modify-path     do not edit shell files
  --yes                do not ask; never deletes data or raises privileges
  --confirm-purge      with --purge --yes: confirm deleting all data
  --dry-run            show what would happen
  --verbose, --debug   more detail
  --no-color           plain output
  --help               this text

Languages: en, pl, de, fr, es (JAMRELAY_LANGUAGE or the system locale).
USAGE
}

say() { printf '%s\n' "$*"; }
die() {
  printf 'x %s\n' "$1" >&2
  exit "${2:-1}"
}
have() { command -v "$1" >/dev/null 2>&1; }

temporary=''
partial=''
clean() {
  if [ -n "$temporary" ]; then rm -rf "$temporary"; fi
  if [ -n "$partial" ]; then rm -rf "$partial"; fi
}

fetch() { # url file; settings in ~/.curlrc and ~/.wgetrc must not weaken TLS
  if have curl; then
    curl -q --proto '=https@@TEST_PROTO@@' --tlsv1.2 -fsSL --retry 3 --connect-timeout 20 -o "$2" "$1"
  elif have wget; then
    WGETRC=/dev/null wget -q -t 3 -T 60 -O "$2" "$1"
  else
    die 'curl or wget is required.'
  fi
}

sha256_of() {
  if have sha256sum; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif have shasum; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  elif have openssl; then
    openssl dgst -sha256 "$1" | sed 's/^.* //'
  else
    die 'No tool to compute SHA-256 was found (sha256sum, shasum or openssl).'
  fi
}

# The versions JamRelay runs on, with npm: some distributions package npm separately.
node_works() {
  "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' \
    >/dev/null 2>&1
}

platform() {
  local system machine
  system=$(uname -s)
  machine=$(uname -m)
  case "$system" in
    Linux) system=linux ;;
    Darwin)
      system=darwin
      # A shell translated by Rosetta reports x86_64 on Apple silicon.
      if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then machine=arm64; fi
      ;;
    MINGW* | MSYS* | CYGWIN*)
      die 'On Windows use PowerShell: irm https://jamrelay.com/i | iex'
      ;;
    *) die "Unsupported operating system: $system" ;;
  esac
  case "$machine" in
    x86_64 | amd64) machine=x64 ;;
    aarch64 | arm64) machine=arm64 ;;
    *) die "Unsupported architecture: $machine (needs x86-64 or 64-bit ARM)" ;;
  esac
  printf '%s-%s' "$system" "$machine"
}

# The official builds need glibc 2.28 (Linux) or macOS 13.5.
private_node_possible() {
  local version major minor
  case "$1" in
    linux-*)
      version=$(getconf GNU_LIBC_VERSION 2>/dev/null | sed 's/^glibc //') || return 1
      major=${version%%.*} minor=${version#*.}
      minor=${minor%%.*}
      [ -n "$version" ] && { [ "$major" -gt 2 ] || [ "$minor" -ge 28 ]; }
      ;;
    *)
      version=$(sw_vers -productVersion 2>/dev/null) || return 1
      major=${version%%.*} minor=${version#*.}
      minor=${minor%%.*}
      [ "$major" -gt 13 ] || { [ "$major" -eq 13 ] && [ "$minor" -ge 5 ]; }
      ;;
  esac
}

package_manager_hint() {
  if have brew; then
    say '  brew install node'
  elif have pacman; then
    say '  sudo pacman -S nodejs npm'
  elif have dnf; then
    say '  sudo dnf install nodejs npm'
  elif have apt-get; then
    say '  Debian and Ubuntu: see https://nodejs.org/en/download (their own packages are often too old)'
  else
    say '  https://nodejs.org/en/download'
  fi
}

install_node() { # platform, directory of the runtime, offline directory
  local name="node-v$NODE_VERSION-$1" expected actual archive
  expected=$(node_sha256 "$1") || die "No Node.js build is known for $1."
  mkdir -p "$2" 2>/dev/null && [ -w "$2" ] ||
    die "No permission to write to $2. Choose another place with --install-dir."
  partial="$2/.partial-$$"
  rm -rf "$partial"
  mkdir "$partial"
  archive="$temporary/$name.tar.gz"
  if [ -n "$3" ]; then
    [ -f "$3/$name.tar.gz" ] ||
      die "Offline installation without Node.js needs $name.tar.gz in $3 ($NODE_URL/v$NODE_VERSION/)."
    cp "$3/$name.tar.gz" "$archive"
  else
    say "> Downloading Node.js $NODE_VERSION"
    fetch "$NODE_URL/v$NODE_VERSION/$name.tar.gz" "$archive" ||
      die 'Node.js could not be downloaded. Check the network connection.'
  fi
  actual=$(sha256_of "$archive")
  [ "$actual" = "$expected" ] || die 'The Node.js download is damaged (SHA-256 mismatch). Nothing was installed.'
  tar -xzf "$archive" -C "$partial" --no-same-owner
  if [ ! -d "$2/$name" ]; then mv "$partial/$name" "$2/$name" 2>/dev/null || [ -d "$2/$name" ]; fi
  rm -rf "$partial"
  partial=''
}

write_bootstrap() {
  cat >"$1" <<'JAMRELAY_BOOTSTRAP'
@@BOOTSTRAP@@
JAMRELAY_BOOTSTRAP
}

main() {
  local yes='' dry='' offline='' directory='' action="$ACTION" option value
  local arguments=("$@")
  while [ $# -gt 0 ]; do
    option=$1
    shift
    case "$option" in
      --help | -h)
        usage
        exit 0
        ;;
      --version)
        case "${1:-}" in
          '' | --*)
            say '@@VERSION@@'
            exit 0
            ;;
        esac
        shift
        ;;
      --yes) yes=1 ;;
      --dry-run) dry=1 ;;
      --uninstall | --rollback) action=${option#--} ;;
      --no-start | --no-setup | --no-modify-path | --repair | --update | --restore-data) ;;
      --purge | --confirm-purge | --verbose | --debug | --no-color) ;;
      --channel | --mode | --install-dir | --port | --offline | \
        --channel=* | --mode=* | --install-dir=* | --port=* | --offline=* | --version=*)
        case "$option" in
          *=*) value=${option#*=} ;;
          *)
            value=${1:-}
            case "$value" in '' | --*) die "Option $option needs a value." 2 ;; esac
            shift
            ;;
        esac
        case "$option" in
          --install-dir*) directory=$value ;;
          --offline*) offline=$value ;;
          --mode*) if [ "$value" = offline ] && [ -z "$offline" ]; then offline=. ; fi ;;
        esac
        ;;
      *) die "Unknown option: $option (see --help)" 2 ;;
    esac
  done

  local target receipt node='' runtime='' found script_directory
  target=$(platform)
  : "${HOME:?HOME is not set}"
  umask 022
  temporary=$(mktemp -d "${TMPDIR:-/tmp}/jamrelay.XXXXXXXX")
  trap clean EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP
  script_directory=$PWD
  if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
    script_directory=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
  fi
  if [ "$offline" = . ]; then offline=$script_directory; fi

  # An installation that exists decides where its private Node.js lives.
  receipt="${XDG_STATE_HOME:-$HOME/.local/state}/jamrelay/install.json"
  if [ -f "$receipt" ]; then
    found=$(sed -n 's/^  "installDir": "\(.*\)",$/\1/p' "$receipt")
    if [ -n "$found" ]; then directory=$found; fi
  fi
  if [ -z "$directory" ]; then
    if [ "$(id -u)" -eq 0 ]; then
      directory=/usr/local/lib/jamrelay
    else
      directory=$HOME/.local/lib/jamrelay
    fi
  fi
  case "$directory" in /*) ;; *) directory=$PWD/$directory ;; esac

  local wanted="$directory/runtime/node-v$NODE_VERSION-$target" older=''
  for found in "$directory"/runtime/node-v*; do
    if node_works "$found/bin/node"; then older=$found; fi
  done
  if node_works "$wanted/bin/node"; then
    runtime=$wanted
  elif [ -n "$older" ] && { [ -n "$dry" ] || [ "$action" != install ]; }; then
    runtime=$older
  elif [ -z "$older" ] && have node && have npm && node_works "$(command -v node)"; then
    # Its real path: a version manager may change what "node" means later.
    node=$(node -p process.execPath)
  else
    if ! private_node_possible "$target"; then
      say 'JamRelay needs Node.js 22.13 or newer with npm. Install it, then run this again:'
      package_manager_hint
      exit 1
    fi
    if [ -z "$older" ]; then
      say 'JamRelay needs Node.js 22.13 or newer with npm, which this machine does not have.'
      say "A private copy of Node.js $NODE_VERSION from nodejs.org (about 200 MB) can be placed in"
      say "  $directory/runtime"
      say 'It changes nothing else on the system and needs no administrator rights.'
      say 'To install it for the whole system instead:'
      package_manager_hint
      if [ -n "$dry" ]; then
        say 'Dry run: nothing was changed. The remaining checks need Node.js.'
        exit 0
      fi
      if [ -z "$yes" ]; then
        if [ ! -t 1 ] || ! { : </dev/tty; } 2>/dev/null; then
          die 'No terminal to ask on. Run again with --yes to confirm.'
        fi
        printf 'Download it? [Y/n] '
        read -r value </dev/tty || value=n
        case "$value" in '' | [YyTtJjOoSs]*) ;; *) die 'Cancelled. Nothing was changed.' 130 ;; esac
      fi
    fi
    if [ "$action" = uninstall ]; then
      install_node "$target" "$temporary/runtime" "$offline"
      node="$temporary/runtime/node-v$NODE_VERSION-$target/bin/node"
    else
      install_node "$target" "$directory/runtime" "$offline"
      runtime=$wanted
    fi
  fi
  if [ -n "$runtime" ]; then
    node=$runtime/bin/node
    PATH="$runtime/bin:$PATH"
    export JAMRELAY_BOOT_RUNTIME="${runtime##*/}"
  fi

  write_bootstrap "$temporary/bootstrap.mjs"
  export PATH JAMRELAY_BOOT_ACTION="$ACTION" JAMRELAY_BOOT_SCRIPT_DIR="$script_directory"
  # Lets Node.js follow HTTPS_PROXY like curl does.
  export NODE_USE_ENV_PROXY=1
  # When the script itself comes through a pipe, questions go to the terminal.
  if [ ! -t 0 ] && [ -t 1 ] && { : </dev/tty; } 2>/dev/null; then
    "$node" "$temporary/bootstrap.mjs" ${arguments[@]+"${arguments[@]}"} </dev/tty
  else
    "$node" "$temporary/bootstrap.mjs" ${arguments[@]+"${arguments[@]}"}
  fi
}

# Everything runs from here, so a download cut short does nothing.
main "$@"
