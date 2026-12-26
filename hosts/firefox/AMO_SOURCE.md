# BMXt — Firefox source submission (AMO)

Mozilla add-on reviewers need **reviewable source** and **reproducible build instructions** when the shipped package is bundled (WXT/Vite) and includes WASM. This file is the canonical guide for the Firefox host.

## Layout

| Path | Role |
|------|------|
| `shared/` | Browser-agnostic code (TypeScript features, Rust/`bmxt-core` WASM, entrypoints, public assets, command manifest) |
| `hosts/firefox/` | Firefox WXT config, gecko id, this document, AMO source zip helper |
| `hosts/chrome/` | Chrome-only packaging (not required to build the Firefox add-on) |

## Toolchain (pin these)

| Tool | Pin / location |
|------|----------------|
| Node.js | `.nvmrc` at repo root |
| pnpm | `package.json` → `packageManager` (enable via Corepack) |
| Lockfile | `pnpm-lock.yaml` — use `pnpm install --frozen-lockfile` |
| Rust | stable toolchain + target `wasm32-unknown-unknown` |
| wasm-pack | `bash scripts/install-wasm-pack.sh` (pins **0.15.0**) |

## Build the Firefox add-on

From the **repository root**:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm run build:firefox
```

Production packages (extension + AMO source):

```bash
pnpm run package:firefox
# or both hosts: pnpm run package
```

### Outputs

| Artifact | Path |
|----------|------|
| Unpacked extension | `.output/firefox-mv3/` |
| Extension zip (AMO upload) | `.output/bmxt-<version>-firefox.zip` |
| Source tarball (AMO review) | `.output/bmxt-<version>-firefox-sources.tar.gz` |

Load unpacked in Firefox: `about:debugging` → This Firefox → Load Temporary Add-on → select `.output/firefox-mv3/manifest.json`.

### Temporary Reload and https host permissions

Firefox MV3 treats `host_permissions` as Origin Controls (optional). A clean temporary load grants https hosts on **ADDON_INSTALL**; clicking **Reload** after a rebuild often drops that grant, so `scripting + https host` looks **NG** until hosts are restored.

BMXt’s Firefox host adapter sets:

- `granted_host_permissions: true` — auto-grant on temporary install (AMO permanent installs force this off at parse time). **Only in `build:firefox` / `dev:firefox`**: `package:firefox` sets `BMXT_FIREFOX_STORE_PACKAGE=1` and the AMO zip omits the key (AMO's linter warns that it is privileged-only)
- `optional_host_permissions` — same https / localhost origins so `permissions.request` can run after Reload (in every build)

After Reload, click the toolbar button or press **Alt+Shift+C**. Those are Firefox user actions, and the extension starts `permissions.request` before any `await`. A temporary add-on has no about:addons site-access switch. **`aboutbmxt -system`** reports the result; it can request access only when that Enter is still a live user action. If the host row stays NG, use the toolbar button or shortcut, accept the prompt, and run the check again.

## Extension id

`browser_specific_settings.gecko.id` is fixed as **`bmxt@unrsports`** (see `hosts/manifest-base.ts`). Confirm before AMO listing if a different id is required.

## Listing: Experimental badge, name, description, privacy policy

These fields live in **Add-ons Developer Hub**, not in the XPI. Updating `site/index.html` / GitHub Pages alone does **not** refresh the text AMO shows on `/privacy/` — AMO keeps its **own stored copy** (`has_privacy_policy: true` on the public API; the listing still showed float / experimental wording after the canonical policy moved on).

### Clear the Experimental badge

1. Open [Add-ons Developer Hub](https://addons.mozilla.org/developers/) → BMXt → **Edit Listing** / **Edit Information**.
2. **Basic Information** → uncheck **This add-on is experimental**.
3. Save.

### Name and store description

1. **Name** — drop “Demo” (target: `BMXt: Browser Manipulator X Terminal` / locales in `shared/public/_locales/`).
2. **Description** — short AMO blurb: `store/amo-listing-en.txt` / `store/amo-listing-ja.txt` (under-development; no demo / float). Longer CWS-style copy: `store/description_*.txt`.
3. Save. Slug `bmxt-demo-browser-terminal` may stay until you change the AMO URL slug separately.

### Refresh the AMO privacy-policy copy

Canonical HTML: **`site/index.html`** → https://unrsports.github.io/bmxt/  
AMO paste (English body): **`store/amo-privacy-en.txt`** (current-spec text; no float / experimental wording).

1. Confirm GitHub Pages matches the under-development disclaimer and Family sync / CLI sections.
2. Developer Hub → **Edit Listing** → **Privacy Policy**.
3. Paste from **`store/amo-privacy-en.txt`** (EN field; JA separately if Hub requires) and **Save** so `/firefox/addon/…/privacy/` stops serving the old snapshot.

## Data collection (manifest)

`browser_specific_settings.gecko.data_collection_permissions.required` is **`["none"]`**: BMXt keeps prompt history / UI settings in `chrome.storage.local` and does not transmit data outside the extension.

## Automated validation notes (warnings)

| Finding | Status |
|---------|--------|
| Icon size mismatch | Fixed — sized `icon-16/32/48/128.png` match manifest keys |
| `windows.onBoundsChanged` | Fixed — removed; popup page `resize`/`pagehide` persists bounds |
| `granted_host_permissions` ignored for non-privileged add-ons | Fixed — omitted from the `package:firefox` zip (kept only for temporary installs) |
| `strict_min_version` vs Firefox for Android 142 (`data_collection_permissions`) | Fixed — `gecko.strict_min_version` is 142.0 (the linter checks Android against it when `gecko_android` is absent) |
| Unsafe `innerHTML` in `vendor-react` chunk | **Expected** — react-dom's internal `setInnerHTML`, reached only through `dangerouslySetInnerHTML` (not extension-authored DOM injection). BMXt UI does not use `dangerouslySetInnerHTML` or assign `innerHTML` in app code. AMO treats this as a warning for trusted frameworks; submission notes may cite this section. |

## Minimum Firefox version

| Key | Value | Reason |
|-----|-------|--------|
| `gecko.strict_min_version` | **142.0** | `data_collection_permissions` needs desktop 140 / Android 142; without `gecko_android` the AMO linter applies this value to Android too. Also covers tabGroups |

AMO compatibility is **Firefox desktop only**. Do not add `gecko_android`. After upload, confirm the listed version has no Android range.

## Chrome-only features (not Firefox parity yet)

The same `shared/` tree may contain Chrome-oriented APIs (Translator, File System Access, favicon permission). Firefox builds omit Chrome-only **manifest** permissions (`favicon`, `commands.*.global`). Runtime stubs / feature flags are tracked separately; core shell commands are the Firefox smoke target.

## Source archive for reviewers

`pnpm run package:firefox` writes **`.output/bmxt-<version>-firefox-sources.tar.gz`** (full repo inputs needed to reproduce the build). Members are taken from git (tracked + untracked files that are not ignored), so `node_modules`, `.output`, built wasm/js copies under `shared/public/`, fuzz corpus / logs and local caches never enter it. Only regular files are packed: AMO rejects archives that contain symbolic / hard links or device files, and the script stops with the offending paths instead. Attach that archive on AMO together with **`bmxt-<version>-firefox.zip`**, and point reviewers at **this file**.

Do not use any `bmxt-*-sources.zip` left from older WXT defaults — that archive was incomplete for this monorepo layout.
