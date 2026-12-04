# Production build & store submission

<a id="production-build"></a>

## Production Build

```bash
pnpm run build              # both → .output/chrome-mv3 + .output/firefox-mv3
pnpm run build:chrome       # Chrome only → .output/chrome-mv3
pnpm run build:firefox      # Firefox only → .output/firefox-mv3
```

Store zips: **`pnpm run package`** (Chrome + Firefox) / **`pnpm run package:chrome`** / **`pnpm run package:firefox`** → `.output/bmxt-<version>-{chrome|firefox}.zip`.

### Firefox — load unpacked (temporary)

WXT’s Firefox MV3 **dev** runner is limited; preferred local loop:

1. **`pnpm run build:firefox`**
2. Firefox → **`about:debugging#/runtime/this-firefox`** → **Load Temporary Add-on…**
3. Select **`.output/firefox-mv3/manifest.json`**
4. Open BMXt from the toolbar, or **Alt+Shift+C** while Firefox is focused (manifest uses Gecko key order; Chrome keeps **Shift+Alt+C**. Firefox has no OS-wide `commands.*.global` — check **about:addons** → gear → **Manage Extension Shortcuts** if it still does not fire)

AMO reviewers: attach **`pnpm run package:firefox`** → **`.output/bmxt-<version>-firefox-sources.tar.gz`** and follow **[`hosts/firefox/AMO_SOURCE.md`](../hosts/firefox/AMO_SOURCE.md)** (`gecko.id` **`bmxt@unrsports`**, `gecko.strict_min_version` **140.0**, `gecko_android.strict_min_version` **142.0**).

<a id="store-submission"></a>

## Store Submission (Reference)


**Chrome Web Store** — build and package locally:

```bash
pnpm run build:chrome
pnpm run package:chrome   # writes .output/bmxt-<version>-chrome.zip
```

You can automate submission with the [WXT publishing guide](https://wxt.dev/guide/essentials/publishing) or [Browser Platform Publish (bpp)](https://bpp.browser.market). This repo includes **`.github/workflows/submit.yml`** (manual **`workflow_dispatch`**) which runs **`pnpm run build:chrome`**, **`pnpm run package:chrome`**, and uploads **`.output/bmxt-*-chrome.zip`** via **`PlasmoHQ/bpp@v3`**. Store credentials belong in the GitHub secret **`SUBMIT_KEYS`** only — never commit them.

**Firefox (AMO)** — separate path (do not mix into the Chrome submit workflow):

```bash
pnpm run build:firefox
pnpm run package:firefox
# → .output/bmxt-<version>-firefox.zip
# → .output/bmxt-<version>-firefox-sources.tar.gz   (AMO source review)
```

Both hosts at once: **`pnpm run package`**. See **[`hosts/firefox/AMO_SOURCE.md`](../hosts/firefox/AMO_SOURCE.md)** (including how to clear the AMO **Experimental** listing flag in Developer Hub — it is not part of the XPI).

<a id="license"></a>

## License


This project is licensed under [Apache License 2.0](../LICENSE).

<a id="roadmap"></a>

## Roadmap

1. UI and behavior: design, implementation, and testing
2. Refine key operations in the core **tab** command / picker flows
3. ~~Add history and bookmark operations~~ — **done** (`bookmark` / `history` commands, Family `--open|--save|--both`, ZIP backup; see **[`bookmark`](#bookmark-command)** · **[`history`](#history-command)** · todo §9)
4. Improve multi-terminal behavior
5. Support pure command-line operation and additional automation flows
6. **Terminal CLI peer (`hosts/cli`)** — Family DataChannel peer + localhost auto-connect + **`bmxt exec`** oneshot + **`bmxt mcp`** stdio facade + **`bmxt daemon`** connection host (OS-neutral stop) + **`bmxt system`** process inventory / stop-by-pid + Profile I/O gates + bookmark/history / cross-browser send + peer **`aboutbmxt`/`dom`/`nav`** + command-base pickers / **`--focus`** + main-screen candidate menu (see **[Terminal CLI peer](#terminal-cli-peer)** · todo §10–§21); polish packaging / same-PC smoke

---

<a id="japanese"></a>

