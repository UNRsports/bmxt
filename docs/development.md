# Development

<a id="development"></a>

## Development


After installing dependencies, start the development build (see **Development startup** below for the full flow).

```bash
pnpm install --frozen-lockfile        # preferred when pnpm-lock.yaml is present
pnpm run dev   
```

`pnpm run dev` runs **`wxt`**: a watch build that updates **`.output/chrome-mv3-dev`**. Keep the terminal process running while you work.

If you change **`shared/manifest/bmxt-codegen.json`**, run **`pnpm run codegen`** before reloading the extension so generated TypeScript stays in sync.

<a id="development-startup"></a>

### Development startup (step-by-step)


1. **Install JS dependencies:** **`corepack enable`** (first time), then **`pnpm install --frozen-lockfile`** when **`pnpm-lock.yaml`** is present (preferred). Use **`pnpm install`** only when you are updating dependencies and will refresh the lockfile. **postinstall** runs **`wxt prepare -c hosts/chrome/wxt.config.ts`** (generates **`shared/.wxt/types/`**). See **[pnpm dependencies and security](overview.md#pnpm-dependencies)**.
2. **Rust toolchain (command core):** `rustup target add wasm32-unknown-unknown` and **`bash scripts/install-wasm-pack.sh`** (pinned **wasm-pack 0.15.0**; CI uses the same). Optional local check: **`cargo test -p bmxt-core`**.
3. **Codegen (when needed):** After editing **`shared/manifest/bmxt-codegen.json`**, run **`pnpm run codegen`** so TS + Rust generated files match the manifest.
4. **Start dev:** From the repo root, run **`pnpm run dev`** (runs **`build:wasm`** then background-services then WXT). Leave this process running; it rebuilds the extension on file changes.
5. **Load in Chrome:** Open `chrome://extensions`, enable **Developer mode**, **Load unpacked**, and select **`.output/chrome-mv3-dev`** (created by WXT dev).
6. **Open BMXt:** Click the extension toolbar icon to open the BMXt window.
7. **After edits:** When WXT finishes rebuilding, use **Reload** on the extension card (or reload the BMXt tab) so the Service Worker and UI pick up changes.

<a id="testing"></a>

### Testing

**JS/TS** tests live under **`tests/`** (not under `lib/` or the repo root). Layout details: **[`tests/README.md`](../tests/README.md)**.

**E2E browser lifecycle** (launch unpacked Chrome/Firefox extensions, resolve `extensionOrigin`, open extension pages) uses **[webxdriver](https://github.com/UNRsports/webxdriver)** (`devDependency`, pinned GitHub tag **`v0.1.0`**). BMXt-specific helpers (prompt / tutorial / `.bmxt-*` asserts, **`BMXT_E2E_BROWSER`**, `.output/{chrome,firefox}-mv3` paths) stay in **`tests/e2e/harness.ts`**.

**Related docs (scattered READMEs):**

| Doc | Topic |
|-----|--------|
| **[`tests/README.md`](../tests/README.md)** | Unit / property / E2E layout and how to add tests |
| **[`hosts/README.md`](../hosts/README.md)** | Chrome / Firefox host packages and build/package scripts |
| **[`hosts/firefox/AMO_SOURCE.md`](../hosts/firefox/AMO_SOURCE.md)** | Firefox AMO source kit |
| **[`scripts/fixtures/dispatch/README.md`](../scripts/fixtures/dispatch/README.md)** | Golden Effect contracts (`effects.json`) for WASM `run` |
| **[`shared/manifest/templates/README.md`](../shared/manifest/templates/README.md)** | Command-add templates (closed vocabulary) |
| **[`shared/public/assets/wasm/bmxt-gaze/README.md`](../shared/public/assets/wasm/bmxt-gaze/README.md)** | Optional gaze WASM module (build notes) |

<a id="testing-how-to-run"></a>

#### How to run

| What | Command | Notes |
|------|---------|--------|
| **Unit + property (JS/TS)** | **`pnpm test`** | No browser. Fast. |
| **Rust / WASM** | **`cargo test -p bmxt-core`** | Not included in `pnpm test`. |
| **E2E (Chrome)** | **`pnpm run build:chrome`** → **`pnpm run test:e2e:chrome`** | Headless WebDriver + Chrome for Testing via **webxdriver**. Loads **`.output/chrome-mv3`**. |
| **E2E (Firefox)** | **`pnpm run build:firefox`** → **`pnpm run test:e2e:firefox`** | Headless WebDriver + geckodriver via **webxdriver**. Loads **`.output/firefox-mv3`**. |
| **E2E (both)** | **`pnpm run test:e2e:all`** | Chrome then Firefox (builds required separately or via **`verify`**). |
| **E2E (Family mesh)** | **`pnpm run test:e2e:family-mesh`** | Two Chrome profiles + a spawned `bmxt daemon` (A↔B mesh). Needs a free **:17653** (stop your own daemon first); `verify` runs it when the port is free. Binary: **`BMXT_E2E_BMXT_BIN`** (verify uses `$CARGO_TARGET_DIR/debug/bmxt` or `target/debug/bmxt`). |
| **E2E (setup wizard)** | **`pnpm run test:e2e:cli-setup`** | Opt-in (not in `verify`). Daemon `/setup` page → claim → 6-digit code → Family join → WebRTC → settings push, driven through the same hub rpc as `bmxt setup`. Needs a free **:17653**, **`build:chrome`**, and a current `bmxt` (`BMXT_E2E_BMXT_BIN`). |
| **Full CI gate** | **`pnpm run verify`** | Manifest / codegen / Rust / WASM / `tsc` / unit / **build** / E2E. |

One-liner after a production build already exists:

**Full gate (match CI):** **`pnpm run verify`** — manifest / no-fetch / generated → **`cargo test -p bmxt-core`** → **`build:wasm`** → **`tsc --noEmit`** → **`pnpm test`** → **`build:chrome`** + WebDriver E2E → **`build:firefox`** + WebDriver E2E.

| Layer | Command | Location |
|-------|---------|----------|
| **TS unit** | **`pnpm test`** | **`tests/unit/`** — Node.js `node:test` / `node:assert`. Globs: `tests/unit/**/*.test.ts`, `tests/unit/**/*.test.mjs`. |
| **Property** | (included in **`pnpm test`**) | **`tests/property/`** — **fast-check** + `node:test` (incl. UTF-16/UTF-8 caret conversion and **TS↔WASM** host entrypoints). |
| **E2E** | **`pnpm run test:e2e:chrome`** / **`test:e2e:firefox`** / **`test:e2e:all`** | Headless **WebDriver** under **`tests/e2e/`** (**webxdriver** lifecycle + BMXt `harness.ts`). See **[`tests/README.md`](../tests/README.md)**. |
| **Rust / WASM** | **`cargo test -p bmxt-core`** | **`shared/crates/bmxt-core/`** only (Cargo convention; **not** under **`tests/`**). |

**Adding a TS unit test:** **`tests/unit/features/<same-path-as-lib>/<name>.test.ts`**, import from **`lib/features/...`** with a **`.ts`** extension. Do **not** colocate `*.test.ts` under `lib/`.

<a id="testing-e2e-coverage"></a>

#### What E2E covers

Shared specs under **`tests/e2e/`** run on both Chrome and Firefox: command smoke (`commands-smoke.test.ts` + `command-matrix.ts`), prompt integrity, and CJK caret behavior. Lifecycle details and env vars: **[`tests/README.md`](../tests/README.md)**. Effect-level golden contracts (no browser): **[`scripts/fixtures/dispatch/`](../scripts/fixtures/dispatch/)** — see **[`scripts/fixtures/dispatch/README.md`](../scripts/fixtures/dispatch/README.md)**.

<a id="project-layout"></a>

### Project layout (WXT)

| Path | Role |
|------|------|
| **`shared/entrypoints/background/`** | Service Worker (`index.ts`) — window launch, `runDispatch`, effects |
| **`shared/entrypoints/bmxt/`** | Extension UI page → built as **`bmxt.html`** (`main.tsx` + `index.html`) |
| **`shared/entrypoints/bmxt-nav-overlay.content/`** | Nav content script on https pages |
| **`shared/entrypoints/bmxt-setup.content/`** | `bmxt setup` content script on the door's `/setup` page only |
| **`shared/public/`** | Static assets: **`_locales/`**, **`icon.png`**, **`background-services.js`**, **`bmxt_core_bg.wasm`** (from **`build:wasm`**) |
| **`shared/crates/bmxt-core/`** | Rust/WASM command core (parse, registry, cmd `run`, compound/pipe plan, tabs-picker plan) |
| **`shared/lib/wasm/bmxt-core/`** | wasm-pack glue (`bmxt_core.js` + `.wasm`) |
| **`hosts/chrome/`**, **`hosts/firefox/`**, **`hosts/cli/`** | Per-browser WXT configs (+ Firefox AMO kit) and the terminal Family peer — see **[`hosts/README.md`](../hosts/README.md)** · **[Terminal CLI peer](commands/cli.md#terminal-cli-peer)** |
| **`shared/lib/features/`** | Feature modules (see table below) |
| **`tests/`** | JS/TS tests only — unit, property (fast-check), headless WebDriver E2E (see **[Testing](#testing)** and **[`tests/README.md`](../tests/README.md)**). Rust stays under **`shared/crates/bmxt-core/`**. |
| **`shared/manifest/bmxt-codegen.json`** | Command registry + Effect schema (single source; run **`pnpm run codegen`**). Templates: **[`shared/manifest/templates/README.md`](../shared/manifest/templates/README.md)** |
| **`scripts/fixtures/dispatch/`** | Golden Effect contracts for WASM `run` — **[`README`](../scripts/fixtures/dispatch/README.md)** |
| **`pnpm-lock.yaml`** | Lockfile — install with **`pnpm install --frozen-lockfile`** |
| **`site/`** | GitHub Pages — privacy policy (`index.html`), welcome page (`welcome.html`, `welcome-content.json`, `welcome/` images) |
| **`docs/`** | Project documentation (command reference, architecture, development) |
| **`.output/`** | Build output (gitignored): **`chrome-mv3`**, **`firefox-mv3`**, zips from **`package`** / **`package:chrome`** / **`package:firefox`** (`bmxt-<ver>-chrome.zip`, `bmxt-<ver>-firefox.zip`) |

**Build scripts:** **`pnpm run build`** builds **both** Chrome and Firefox (wasm once). Prefer **`build:chrome`** / **`build:firefox`** for a single target. **`package`** zips **both**; **`package:chrome`** / **`package:firefox`** zip one host. **`verify`** uses **`build:chrome`** then Chromium e2e. **`postinstall`** runs **`wxt prepare -c hosts/chrome/wxt.config.ts`**. WASM binary budget: **≤ 2048 KiB (2 MiB)** (`scripts/build-wasm.mjs` / `benchmark:launch`) — a project ceiling against unnoticed growth, not a browser or store limit.

<a id="main-sources"></a>

### Main Sources

- `entrypoints/bmxt/main.tsx` — Extension page entry (thin wrapper around `BmxtTerminal`)
- `bmxt-ui.css` — Window styles at repo root (imported from `entrypoints/bmxt/main.tsx`)
- `lib/features/bmxt-window/` — Main BMXt window UI (`bmxt-terminal.tsx`, session log/history hooks, etc.)
- `lib/features/cli-setup/` — `bmxt setup` extension side (claim, setup session, settings receiver, pre-setup backup)
- `lib/features/side-picker/` — Shared side-column picker UI (panels, keyboard kernel, wrappers, **`tree/`** for bookmark/history)
- `lib/features/bookmark/` — Bookmark list / tree picker / send (`bookmark-picker-wrapper.tsx`, fold state, `submitConstructedLine` actions)
- `lib/features/history/` — History list / tree picker (`history-picker-wrapper.tsx`, month→day→visit fold)
- `lib/features/release-notes/release-notes.json` — In-app upgrade banner text (keys must match `package.json` `version`)
- `lib/features/welcome/` — Welcome tab URL builder and update hook (opens hosted **`site/welcome.html`**; content lives under **`site/`** only)
- `lib/features/support/` — In-window support links (official site / NotebookLM manual; friendly labels; open in a normal browser tab)
- `lib/features/extension-storage/` — Storage keys and caps (used by Service Worker and UI)
- `lib/features/tabs/` — Tab picker (`tabs-picker-wrapper.tsx`, `tabs-url-list-picker.tsx`, `use-tab-picker-controller.ts`, `picker-rows.ts`, keyboard extensions, etc.)
- `lib/features/prompt-effects/` — Optional typing FX (`prompt-fire`); Firefox **menu-lite** when the candidate menu is open
- `crates/bmxt-core/` — Rust command core (`src/cmd/*.rs`, compound/pipe, tabs_picker); WASM exports
- `lib/features/bmxt-core/` — TS host: `wasm-host.ts`, `dispatch.ts` (WASM call + msgs expand), registry metadata, tabs-picker wrappers
- `lib/features/dispatch/` — Generated Effect/UiAction types + hand-written **`handlers/effects/`**
- `lib/features/bmxt-window/shell/apply-ui-action.ts` — Opaque `UiActionIR` → React/UI effects
- `lib/features/builtin-commands/` — Generated Tab / IME helpers (`completion-fallback.ts`, `command-subcommands.gen.ts`); Enter continuation SoT is Rust `promptPrefix`
- `lib/features/page-dom/` — DOM injection helpers (`dom -list`)
- `lib/features/search/` — Search mode (`search -list`), cross-scope **`--all`**, in-memory metadata cache for **`--history`** / **`--bookmark`** (`search-cache-store`; rows carry `bookmarkId` / visit metadata)
- `lib/features/sync/bus/apply-remote-bookmarks-ops.ts` — Peer **`bookmarks_ops`** handler
- `lib/features/backup/` — Browser bookmark/history ZIP backup & restore (`bmxt-browser-backup/`)
- `lib/features/snapshot/` — Markdown snapshots (`snapshot -save`), vault/bundled storage, **`search -list --snapshot`**
- `lib/features/bmxt-rule/` — **bmxtRule** stream (`bmxt-rule/1`, validate, serialize, adapters)
- `manifest/bmxt-rule.json` — bmxtRule kind catalog
- `lib/features/command-line/list-output/` — `-list` schema and plain formatters (`ListResult`, `bmxt-list/1`)
- `lib/features/command-line/inter-command/` — closed inter-command vocabulary index
- `manifest/templates/` — new-command templates (checklist, reuse examples)
- `lib/features/command-line/list-commands/` — `-list` producer registry (`*-list-command.ts` plugins, `tryRunPlainListCommand`)
- `lib/features/command-line/commands/` — `CommandEntry` registry (`runCommand`), null-sink redirects
- `lib/features/command-line/command-output.ts` — stdout/stderr channels and session-log encoding (Rust: `bmxt_core::CommandOutput`)
- `hosts/cli/src/command_io.rs` — CLI `CommandIo` + `InteractionMode` (Interactive / NonInteractive `exec`)
- `hosts/cli/src/shell.rs` — CLI REPL main-screen line editor + candidate overlay (todo §20)
- `hosts/cli/src/picker/` — CLI ratatui pickers (tab / URL / peer / oneshot; mirrors extension `features/picker/` independently)
- `hosts/cli/src/dom_nav_host.rs` — CLI peer `dom_list` / `nav_control` / `probe_capabilities` host
- `lib/features/sync/bus/apply-remote-dom-list.ts` / `apply-remote-nav-control.ts` / `apply-remote-probe-capabilities.ts` — peer RPC handlers for CLI §17
- `lib/features/command-line/pipe/` — pipe (`|`) chains and closed consumer registry
- `lib/features/command-line/compound/` — list operators (`&&` / `||` / `;`), exit status (`EXIT_*`), sequential execution
- `lib/features/job/` — Per-scope **`JobRunner`**, cancel handles, optional in-memory audit log (`job-audit-memory`)
- `lib/features/nav/` — Nav overlay feature package
- `lib/features/translate/` — Translation assist (`translate -on` / `-off` / `-setting`, `translation-pair.ts`)
- `lib/features/setting/` — UI settings picker (`setting -list`, `appearance.ts`, `settings-export.ts`, `settings-external-storage.ts`, `settings-bundle-layout.ts`)
- `lib/features/session/` — Terminal sessions (`session-input.ts`, inline pickers, `session-bar.tsx`)
- `scripts/build-background-services.mjs` — Bundles Service Worker helpers into **`public/background-services.js`**

In development mode, edits trigger rebuilds. Reload the extension to verify updates.

<a id="version-upgrade-banner"></a>

### Version upgrade banner & release notes


**Welcome page on extension update** (normal browser tab, separate from the in-window block)

When Chrome reports **`install`** or **`update`**, **`entrypoints/background/index.ts`** calls **`openWelcomePageOnUpdateIfNeeded`**, which opens **`https://unrsports.github.io/bmxt/welcome.html`** **once per version** via **`openWelcomePageTab`** (tracked by **`LAST_SEEN_WELCOME_VERSION_KEY`** in `lib/features/extension-storage/keys.ts`). The page loads **`site/welcome-content.json`** from GitHub Pages.

**Manual / preview URL:** `https://unrsports.github.io/bmxt/welcome.html?lang=ja&v=0.96.3` shows entries through that version. Query **`lang`**: `ja` or `en`. Query **`v`**: semver cap (invalid values are ignored). Omit **`v`** to show the full history. **`aboutbmxt`** and auto-open on update pass **`lang`** from UI settings and **`v`** from the installed manifest version.

**In-window welcome hint** (empty session log, and again with the upgrade block)

When the active session log is **empty** (typical fresh BMXt open), the terminal shows a **welcome hint** above the prompt: welcome copy, the `help` hint, **support links**, and the https injection notice (`shell.reloadHint` / i18n). The same hint also appears above the **version upgrade** block when that block is shown.

**Support links** (**since 0.9.1**; friendly labels only; raw URLs are **not** shown in the UI). Click opens a **normal browser tab** (not the BMXt popup window) via allowlisted URLs in **`lib/features/support/`**:

| Label (JA) | Destination |
|------------|-------------|
| **👉️公式サイト** | `https://bmxt.diozy.net/` |
| **👉️マニュアルサポート（notebookLM）** | NotebookLM notebook (`https://notebook.google.com/notebook/…`) |

EN labels: **👉️ Official site** / **👉️ Manual support (NotebookLM)**. Distinct from **`aboutbmxt`** (GitHub Pages welcome history).

**In-window upgrade block** (first BMXt open after upgrade)

When the extension **`version`** in **`package.json`** (and the built manifest) **does not match** the value stored in **`chrome.storage.local`** under **`bmxt_last_seen_extension_version`** (**`LAST_SEEN_EXTENSION_VERSION_KEY`**), the BMXt window shows **once**, on the **first open after that upgrade**:

1. The usual **welcome** hint (including support links).
2. A **version upgrade** block with the version number and bilingual release notes from **`release-notes.json`**.

Existing **session log** lines are still rendered **below** that block.

**Maintainer workflow**

1. Bump **`package.json`** → **`version`**.
2. Add a matching entry to **`lib/features/release-notes/release-notes.json`**. Keys must equal the version string exactly. Each entry has **`ja`** and **`en`** string arrays (used by the in-window upgrade banner).
3. Prepend a new object to **`site/welcome-content.json`** (`version`, **`ja`** / **`en`** bullet arrays; optional image fields). Place image files under **`site/welcome/`**. Publish **`site/`** to GitHub Pages so the live welcome page matches the repo. Users open the page anytime with **`aboutbmxt`** or after install/update.
4. Prepend the same bullets to **[`docs/changelog.md`](changelog.md)** / **[`docs/ja/changelog.md`](ja/changelog.md)** (accumulated history; keep the pairing table current when shipping with a CLI tag).
5. Build and ship.

If no **`release-notes.json`** entry exists for the current version, placeholder copy is shown that points maintainers at that file.

**Implementation:** welcome tab — **`open-welcome-page-tab.ts`**, **`open-welcome-on-update.ts`**, **`welcome-external-url.ts`**. **`aboutbmxt`** — **`cmd/aboutbmxt.rs`**, **`handlers/effects/open-welcome-page.ts`** (same **`openWelcomePageTab`**). In-window welcome / support links — **`lib/features/support/`** (`ShellSupportLinks`, allowlisted URLs → **`createTabInNormalBrowserWindow`**), i18n **`shell.support.*`**. In-window banner — **`use-version-upgrade-banner.ts`**; **`bmxt-terminal.tsx`** waits until the check finishes before rendering the shell (avoids a flash of log-only UI); **`bmxt-shell.tsx`** renders the blocks; styles in **`bmxt-ui.css`** (`.bmxt-hint a`, `.bmxt-version-upgrade*`).

