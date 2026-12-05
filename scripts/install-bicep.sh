#!/usr/bin/env bash
# Installs the pinned Bicep command line into .tools/bin (decision 0028, D14).
#
# The version and the publisher's SHA-256 of each binary are in infra/bicep.version.json. This
# script fetches that one release from the publisher, checks the SHA-256 and refuses on a
# mismatch: nothing is installed unless the checksum is the pinned one. It is a tool only. It
# downloads no data, calls no employer system and uses no credential.
#
# Who runs it: the CI job `infra`, and the cloud environment's own setup (scripts/cloud-setup.sh).
# A Claude Code session never fetches the binary by hand or by another route: where a session has
# no binary, `pnpm check:infra` says so in one line and the CI job is the proof.
#
# Usage: scripts/install-bicep.sh [--from <file>]
#   --from <file>   install a file already on this machine (checked the same way) and download
#                   nothing. For a machine with no route to the publisher, and for the tests.
# Environment (for the tests): PB_BICEP_VERSION_FILE, PB_TOOLS_DIR.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="${PB_BICEP_VERSION_FILE:-$ROOT/infra/bicep.version.json}"
TOOLS_DIR="${PB_TOOLS_DIR:-$ROOT/.tools}"
TARGET="$TOOLS_DIR/bin/bicep"

FROM=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --from)
      [[ $# -ge 2 ]] || { echo "install-bicep: --from needs a file" >&2; exit 2; }
      FROM="$2"
      shift 2
      ;;
    *)
      echo "install-bicep: unknown argument '$1'. Usage: scripts/install-bicep.sh [--from <file>]" >&2
      exit 2
      ;;
  esac
done

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) PLATFORM="linux-x64" ;;
  Linux-aarch64 | Linux-arm64) PLATFORM="linux-arm64" ;;
  Darwin-x86_64) PLATFORM="osx-x64" ;;
  Darwin-arm64) PLATFORM="osx-arm64" ;;
  *)
    echo "install-bicep: no pinned binary for $(uname -s) $(uname -m). The pinned platforms are in infra/bicep.version.json." >&2
    exit 1
    ;;
esac

# The pin: version, source, binary name and SHA-256 for this platform, one per line.
PIN="$(node -e '
  const pin = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  const asset = (pin.assets ?? {})[process.argv[2]];
  if (!pin.version || !pin.source || !asset?.name || !asset?.sha256) process.exit(1);
  process.stdout.write([pin.version, pin.source, asset.name, asset.sha256].join("\n"));
' "$VERSION_FILE" "$PLATFORM")" || {
  echo "install-bicep: $VERSION_FILE names no version, source or SHA-256 for $PLATFORM." >&2
  exit 1
}
{ read -r VERSION; read -r SOURCE; read -r ASSET; read -r EXPECTED; } <<<"$PIN"

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

if [[ -z "$FROM" && -x "$TARGET" && "$(sha256_of "$TARGET")" == "$EXPECTED" ]]; then
  echo "install-bicep: Bicep $VERSION is already installed at $TARGET."
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
CANDIDATE="$WORK/$ASSET"

if [[ -n "$FROM" ]]; then
  [[ -f "$FROM" ]] || { echo "install-bicep: there is no file at $FROM. Nothing was installed." >&2; exit 1; }
  cp "$FROM" "$CANDIDATE"
else
  URL="$SOURCE/v$VERSION/$ASSET"
  echo "install-bicep: fetching Bicep $VERSION for $PLATFORM from $URL"
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    --retry 3 --output "$CANDIDATE" "$URL" || {
    echo "install-bicep: the download failed. Nothing was installed." >&2
    exit 1
  }
fi

ACTUAL="$(sha256_of "$CANDIDATE")"
if [[ "$ACTUAL" != "$EXPECTED" ]]; then
  echo "install-bicep: REFUSED. The SHA-256 of the file is $ACTUAL and the pin in $VERSION_FILE says $EXPECTED for $ASSET $VERSION. Nothing was installed." >&2
  exit 1
fi

mkdir -p "$TOOLS_DIR/bin"
chmod 0755 "$CANDIDATE"
# Into place in one move, so a half-written file is never the binary.
mv "$CANDIDATE" "$TARGET.new"
mv "$TARGET.new" "$TARGET"
echo "install-bicep: Bicep $VERSION for $PLATFORM installed at $TARGET (SHA-256 checked)."
