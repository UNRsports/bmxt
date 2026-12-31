#!/usr/bin/env bash
# EN: Run a command with the pinned e2e Firefox first on PATH.
# JA: 固定した e2e 用 Firefox を PATH の先頭にしてコマンドを実行する。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).firefox)" "$ROOT/scripts/ci-env.json")"
bash "$ROOT/scripts/install-e2e-firefox.sh"
export PATH="${XDG_CACHE_HOME:-$HOME/.cache}/bmxt/firefox/${VERSION}/firefox:${PATH}"
exec "$@"
