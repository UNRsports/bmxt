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
5. If **Reload** drops https site access, the temporary add-on cannot turn it back on in about:addons. Click the toolbar button or press **Alt+Shift+C**, accept the prompt, then run `aboutbmxt -system` and confirm `scripting + https host` is ok.

AMO reviewers: attach **`pnpm run package:firefox`** → **`.output/bmxt-<version>-firefox-sources.tar.gz`** and follow **[`hosts/firefox/AMO_SOURCE.md`](../hosts/firefox/AMO_SOURCE.md)** (`gecko.id` **`bmxt@unrsports`**, `gecko.strict_min_version` **140.0**). Firefox compatibility is **desktop only**; the manifest does not declare `gecko_android`. After upload, confirm in Developer Hub that the new version has **no Android** compatibility. Chrome Web Store has no phone-support toggle; list copy states that phone / mobile browsers are not supported.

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

