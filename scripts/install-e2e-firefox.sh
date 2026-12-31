#!/usr/bin/env bash
# EN: Install the Firefox build pinned in scripts/ci-env.json for e2e.
#     System Firefox is left untouched; verify puts this binary first on PATH.
# JA: scripts/ci-env.json で固定した Firefox を e2e 用に入れる。
#     システムの Firefox はそのまま。verify がこのバイナリを PATH の先頭に置く。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).firefox)" "$ROOT/scripts/ci-env.json")"
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/bmxt/firefox/${VERSION}"
BIN="$CACHE_ROOT/firefox/firefox"

if [[ -x "$BIN" ]]; then
  current="$("$BIN" --version | awk '{print $3}')"
  if [[ "$current" == "$VERSION" ]]; then
    echo "e2e firefox ${VERSION} already installed at $BIN"
    exit 0
  fi
fi

os="$(uname -s)"
arch="$(uname -m)"
if [[ "$os" != "Linux" || "$arch" != "x86_64" ]]; then
  echo "pinned e2e Firefox ${VERSION} is packaged for Linux x86_64 only (got $os $arch)" >&2
  exit 1
fi

url="https://ftp.mozilla.org/pub/firefox/releases/${VERSION}/linux-x86_64/en-US/firefox-${VERSION}.tar.xz"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "installing e2e firefox ${VERSION}"
curl -fsSL -o "$tmp/firefox.tar.xz" "$url"
mkdir -p "$CACHE_ROOT"
tar -xJf "$tmp/firefox.tar.xz" -C "$CACHE_ROOT"
if [[ ! -x "$BIN" ]]; then
  echo "firefox binary missing after extract: $BIN" >&2
  exit 1
fi
"$BIN" --version
