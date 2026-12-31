#!/usr/bin/env bash
# EN: Install the Node build pinned in scripts/ci-env.json for local `pnpm run verify --gh`.
#     System Node is left untouched; --gh puts this binary first on PATH.
# JA: scripts/ci-env.json で固定した Node を、手元の `pnpm run verify --gh` 用に入れる。
#     システムの Node はそのまま。--gh がこのバイナリを PATH の先頭に置く。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).node)" "$ROOT/scripts/ci-env.json")"
SHA256="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).nodeSha256LinuxX64)" "$ROOT/scripts/ci-env.json")"
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/bmxt/node/v${VERSION}"
BIN="$CACHE_ROOT/bin/node"

if [[ -x "$BIN" ]]; then
  current="$("$BIN" --version | sed 's/^v//')"
  if [[ "$current" == "$VERSION" ]]; then
    echo "verify node ${VERSION} already installed at $BIN"
    exit 0
  fi
fi

os="$(uname -s)"
arch="$(uname -m)"
if [[ "$os" != "Linux" || "$arch" != "x86_64" ]]; then
  echo "pinned verify Node ${VERSION} is packaged for Linux x86_64 only (got $os $arch)" >&2
  exit 1
fi

if [[ ! "$SHA256" =~ ^[0-9a-f]{64}$ ]]; then
  echo "scripts/ci-env.json: nodeSha256LinuxX64 must be a 64-character SHA-256 hex digest" >&2
  exit 1
fi

url="https://nodejs.org/dist/v${VERSION}/node-v${VERSION}-linux-x64.tar.xz"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "installing verify node ${VERSION}"
curl -fsSL -o "$tmp/node.tar.xz" "$url"
echo "${SHA256}  $tmp/node.tar.xz" | sha256sum -c -
mkdir -p "$CACHE_ROOT"
tar -xJf "$tmp/node.tar.xz" -C "$CACHE_ROOT" --strip-components=1
if [[ ! -x "$BIN" ]]; then
  echo "node binary missing after extract: $BIN" >&2
  exit 1
fi
"$BIN" --version
