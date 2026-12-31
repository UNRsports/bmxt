# Overview & key specs

<a id="technical-overview"></a>

## Technical Overview


The following is a technical overview. From the toolbar icon, you can open/focus the BMXt window and run tab/window/group operations plus one-line URL navigation from the command line. Built with [WXT](https://wxt.dev/) (Manifest V3).

**Repository layout (multi-browser):**

| Path | Role |
|------|------|
| **`shared/`** | Browser-agnostic source — entrypoints, `lib/`, Rust/`bmxt-core` WASM, `public/`, command `manifest/` |
| **`hosts/chrome/`** | Chrome MV3 WXT config (**`pnpm run build:chrome`**; **`verify`** / CWS) |
| **`hosts/firefox/`** | Firefox MV3 WXT config + **[AMO source kit](../hosts/firefox/AMO_SOURCE.md)** |
| **`hosts/cli/`** | Terminal Family peer (`bmxt` binary; WebRTC DataChannel) — **[Terminal CLI peer](commands/cli.md#terminal-cli-peer)** · [`hosts/cli/README.md`](../hosts/cli/README.md) |

**Layout:** Command **semantics** (parse / registry / options / pipe·compound plans / tabs-picker plans) live in **Rust → WASM** (`shared/crates/bmxt-core/`, packaged under **`shared/lib/wasm/bmxt-core/`**). TypeScript owns host API effects (`shared/lib/features/dispatch/`), content scripts, and React UI (`shared/lib/features/<feature>/`). Thin host glue is in **`shared/lib/features/bmxt-core/`** (`runDispatch`, `ensureBmxtCore`, UiAction apply). See also `.cursorrules` and **[`hosts/README.md`](../hosts/README.md)**. **Terminal sessions** (tmux-style: one visible, several in the background) share one BMXt window — see **[`session`](commands/session.md#session)**. List pickers open as **side columns** beside the terminal in the same session pane (**[Picker UI](commands/picker-and-tabs.md#picker-ui)**).

**Command-line conventions** (first/second commands, Tab completion, Enter when a second token is required) are summarized in **[Command-line token model](commands.md#command-line-token-model)**.

**Toolchain (since 0.6.9):** the extension shell is built with **[WXT](https://wxt.dev/)** and **[pnpm](https://pnpm.io/)** only. Do **not** use **`npm`**, **`npm ci`**, **`npx`**, or **`package-lock.json`** — the lockfile is **`pnpm-lock.yaml`**. Host manifests live under **`hosts/*/wxt.config.ts`** (WXT `root` = **`shared/`**). Entrypoints are under **`shared/entrypoints/`**; static assets under **`shared/public/`**; build output under **`.output/`** (Chrome prod: **`.output/chrome-mv3`**, Firefox: **`.output/firefox-mv3`**). Since **0.8.0**, TypeScript is **6.x** and command interpretation runs in a bundled **Rust → WASM** core (`shared/crates/bmxt-core/`).

| Former (Plasmo / npm) | Current (WXT / pnpm) |
|-----------------------|----------------------|
| **`tabs/bmxt.tsx`** | **`shared/entrypoints/bmxt/main.tsx`** (+ **`index.html`** → **`bmxt.html`**) |
| **`background.ts`** (repo root) | **`shared/entrypoints/background/index.ts`** |
| **`contents/bmxt-nav-overlay.ts`** | **`shared/entrypoints/bmxt-nav-overlay.content/index.ts`** |
| **`locales/`** | **`shared/public/_locales/`** |
| **`build/chrome-mv3`** | **`.output/chrome-mv3`** |
| Manifest in **`package.json`** | **`hosts/chrome/wxt.config.ts`** / **`hosts/firefox/wxt.config.ts`** (+ **`version`** still in root **`package.json`**) |
| **`npm ci`** / **`package-lock.json`** | **`pnpm install --frozen-lockfile`** / **`pnpm-lock.yaml`** |

<a id="key-specs"></a>

## Key Specs

- **UI**: Extension page opened in a dedicated popup window without a tab bar (WXT unlisted page **`shared/entrypoints/bmxt`**; `chrome.windows.create({ type: "popup" })`). The window UI is implemented in **`shared/lib/features/bmxt-window/`** (`BmxtTerminal`); **`shared/entrypoints/bmxt/main.tsx`** is a thin entry that mounts it.
- **Input**: Prompt line is rendered with a transparent `textarea` + mirror layer. Supports Japanese IME composition/commit. **Keyboard-first** interaction drives commands, picker focus, and nav; the **mouse** can still **select and copy** displayed text in the log, prompt mirror, picker lists, hints, and the version-upgrade block (`user-select: text` in **`bmxt-ui.css`**). Clicks on picker rows activate a column without moving filter typing focus away from the tab picker search field. Prompt candidate menus close with keyboard (**Esc** / **↑** at the top). BMXt is a **desktop** extension; phone / mobile browser editions are not supported.
- **State**: **Terminal session logs** (`logsById`, `order`, `activeId`, `namesById`), **open picker columns**, and **pane focus** live in the **BMXt UI page** (React) for the window lifetime — see **[Terminal session state (UI source of truth)](commands/lifecycle.md#terminal-session-state)**. **Prompt command history** is stored in **`chrome.storage.local`** (`bmxt_cmd_history`, cap **300** entries). **UI settings**, **page-active** picker prefs, and similar user metadata use other **`chrome.storage.local`** keys (**`shared/lib/features/extension-storage/keys.ts`**).
- **Background**: Service Worker (**`shared/entrypoints/background/index.ts`**) opens the window on icon click and handles command execution and tab operations.
- **Global shortcuts** (Chrome: `chrome://extensions/shortcuts`; Firefox: **about:addons** → Manage Extension Shortcuts): **`launch-bmxt`** (Chrome default **Shift+Alt+C**; Firefox **Alt+Shift+C**) opens BMXt or focuses an existing window; **`reset-bmxt`** (default **Shift+Alt+R**) clears process-scoped session state **and** command history, then opens or focuses BMXt (see **[BMXt process lifecycle](commands/lifecycle.md#bmxt-process-lifecycle)**).
- **Resource identity**: A search or list hit is identified by factual **absolute path**, then **channel** (`page` / `history` / `bookmark` / `snapshot`), then **instance key** (`tabId`, `lastVisitTime`, `bookmarkId` with name and date added, snapshot `store`+`path`). The same URL stays a separate row per channel. Search rows show **where** the hit lives (open tab, history, bookmark name/date, internal snapshot, or CLI bridge). **`url`** is a reference for URL actions. A snapshot absolute path is `snapshot://store/path`. See **[bmxtRule](architecture.md#bmxt-rule)** and **[`search`](commands/search.md#search-command)**.
- **Opening a snapshot**: **`snapshot --open-url`** opens the origin page in the extension. **`snapshot --open-file`** asks the same-PC BMXt-CLI (features **`snapshot_file_open`** and **`file_transfer`**) to open the Markdown with the OS default app. If the CLI is not running, not connected, or too old, the prompt explains that. See **[`snapshot`](commands/snapshot.md#snapshot)**.
- **Snapshot size and transfer**: One snapshot holds up to about 50 MB. Files move between the extension and the CLI in verified chunks; a transfer started from the prompt shows progress and can be cancelled with **Ctrl+C**.

<a id="permissions-manifest"></a>

### Permissions (host `wxt.config.ts` manifest)


Manifest overrides live in **`hosts/chrome/wxt.config.ts`** / **`hosts/firefox/wxt.config.ts`** (via **`hosts/create-host-wxt-config.ts`**; WXT merges them into the built **`manifest.json`**). Chrome declares **`favicon`**, **`tabs`**, **`tabGroups`**, **`storage`**, **`unlimitedStorage`**, **`windows`**, **`scripting`**, **`history`**, and **`bookmarks`**. Firefox omits **`favicon`** and does not set **`commands.*.global`** (unsupported). **Since 0.8.5:** required **`host_permissions`** include **`https://*/*`** so install/update can inject the content script into already-open **https** tabs **without a page reload** (`shared/lib/features/page-scripting/`). **Todo §11:** also **`http://127.0.0.1:17653/*`** and **`http://localhost:17653/*`** for the optional CLI localhost HTTP listener only (Family-authenticated connection setup) (not general `http://` page scripting). A static content script runs only on **`http://127.0.0.1:17653/setup*`** / **`http://localhost:17653/setup*`** (top frame) for **`bmxt setup`**: it reads the one-time claim token from the URL fragment, hands it to the service worker, and only toggles page state / writes the 6-digit code with `textContent`. The door serves that page only while a setup window is open. In-page scripting (**nav**, **`dom`**, **`search -list --page`**, **`snapshot`** capture, watch, scan, and rules) remains **https-only**; opening / listing / matching **http://** URLs in tabs, history, and bookmarks stays allowed without a broad http host grant. Privileged Service Worker messages **`RUN_CMD`** and **`NAV_CONTROL`** are accepted only from the extension UI pages **`bmxt.html`** (not from content scripts or other extensions). If site access is later turned off under the browser’s extension settings, in-page commands explain how to re-enable it.

**Data handling (aligned with the privacy policy and store text):** **Terminal session output and picker UI** stay in the **BMXt UI page memory** while the window is open (not in the Service Worker). **Prompt command history** and **UI settings** use capped **`chrome.storage.local`** fields (**`lib/features/extension-storage/keys.ts`**). Capture rules are also stored there. **Snapshots** and watch registrations are stored in the extension's IndexedDB (`bmxt_snapshots`). Settings and snapshots may optionally be mirrored to an external folder, an Obsidian Vault, or the CLI bridge (`~/.config/bmxt/bridge/`); `setting -log-export` saves the window log only when the user runs it. Legacy keys such as **`bmxt_terminal_sessions_v1`** may still be **removed on process exit** for cleanup but are **not** the runtime source of truth for logs. The extension page and service worker are not designed to call **`fetch()`** against arbitrary third-party HTTPS URLs; CI runs **`pnpm run check:no-fetch`** (allowlist: **`shared/lib/features/sync/handshake/localhost/`** only) to guard that policy, and the packaged manifest’s **Content Security Policy** is an additional guardrail—Chrome Web Store delivery and browser updates are separate.

The manifest sets **`content_security_policy.extension_pages`** with **`default-src 'self'`**, **`script-src 'self' 'wasm-unsafe-eval'`** (WASM compile), **`connect-src 'self' http://127.0.0.1:17653 http://localhost:17653`**, **`object-src 'self'`**, **`style-src 'self'`**, **`img-src 'self' data: blob:`**, **`font-src 'self' data:`**, and **`worker-src 'self'`**. Extension UI uses external CSS and Constructable Stylesheets for dynamic layout (no `'unsafe-inline'`). See **`hosts/manifest-base.ts`** / host **`wxt.config.ts`** for the exact string.

<a id="reproducible-builds"></a>

### Reproducible builds


Official releases are tagged in Git (`git tag`). To reproduce a store submission from source, check out that tag and run **`pnpm install --frozen-lockfile`** (uses **`pnpm-lock.yaml`**; do **not** use **`pnpm install`** in CI or when you want an exact tree) then **`pnpm run codegen`** and **`pnpm run build`** (or **`pnpm run package`**) so the same dependency tree and codegen path apply. See **[pnpm dependencies and security](#pnpm-dependencies)** for lockfile policy, audit policy, and maintainer checks.

<a id="pnpm-dependencies"></a>

### pnpm dependencies and security


This repository uses **pnpm only** (`package.json` → **`packageManager`**, lockfile **`pnpm-lock.yaml`**). Do **not** run **`npm install`**, **`npm run …`**, **`npx …`**, or create **`package-lock.json`**. CI and README scripts use **`pnpm`** exclusively.

**Direct dependencies** (see **`package.json`**) are **`react@18.2.0`** and **`react-dom@18.2.0`**. **WXT** (`wxt`, `@wxt-dev/module-react`) and other tooling are **devDependencies**. Almost all other packages are **transitive** (WXT uses Vite and related tooling).

**Install for reproducibility**

| Command | When to use |
|---------|-------------|
| **`pnpm install --frozen-lockfile`** | **Default** after clone, in CI, and before release builds. Installs **exactly** what **`pnpm-lock.yaml`** records. |
| **`pnpm install`** | Only when you intentionally change **`package.json`** (new devDependency, bump a direct dependency, etc.) and will commit the updated lockfile. |

**Lockfile policy** — transitive versions are overridden only in the few exact pins under **`package.json` → `pnpm.overrides`** (`shell-quote`, `vite`, `@vitejs/plugin-react`). The full tree is pinned in **`pnpm-lock.yaml`**. Project **`.npmrc`** sets **`save-exact=true`** (do not commit registry tokens). When adding a direct dependency with **`pnpm add`**, pin the version in **`package.json`** (no **`^`**) or rely on **`save-exact=true`**.

Recommended local flow after pulling lockfile changes:

```bash
rm -rf node_modules
pnpm install --frozen-lockfile
pnpm run build
```

**Node.js version** — **`.nvmrc`** is **24** (LTS). **`package.json` → `engines.node`** requires **`>=24`** (contract, not a soft hint). **`@types/node`** is pinned exactly (currently **26.6.12**). **`packageManager`** pins pnpm via Corepack. On first clone, run **`corepack enable`** once.

**CI** (**.github/workflows/ci.yml`**) runs on **`ubuntu-26.04`** with the pins in **`rust-toolchain.toml`**, **`.nvmrc`**, and **`scripts/ci-env.json`**. It runs **`pnpm install --frozen-lockfile`**, **`pnpm exec wxt prepare`**, **`pnpm audit --audit-level=critical`**, then **`pnpm run verify`**. Pull requests also run **`.github/workflows/dependency-review.yml`** (`dependency-review-action`, fail on **critical** only) when the Dependency graph compare API is available (public repo with graph enabled, or private with GitHub Code Security); otherwise that workflow records a skip and **`pnpm audit`** remains the critical gate. **`pnpm audit fix --force`** must **not** be used without review.

**Dependency updates** — **`.github/dependabot.yml`** opens weekly PRs for **npm** and **github-actions**. **Minor/patch** bumps are **grouped** into bulk PRs (majors stay separate); **cooldown** defers brand-new releases for version updates. Prefer those reviewed PRs over ad-hoc bumps. Do **not** add commercial SCA (Snyk / Socket / Mend, etc.); GitHub-native review + lockfile discipline is the supply-chain baseline.

**Known residual audit items** — **`pnpm audit`** may report **high** (and **moderate**) issues in WXT’s build-time toolchain (Vite, esbuild, etc.). These are **not shipped** in the extension bundle; CI gates on **critical** only. Do not “fix” them with **`pnpm audit fix --force`**.

**Local verification (match CI):** **`pnpm run verify --gh`** on a developer machine (installs the pinned Node **24.24.0** when needed, then the same gate as GitHub Actions after install / `wxt prepare` / audit). GitHub CI already has that Node and runs **`pnpm run verify`**. Both first check the pinned toolchain and a free door (`pnpm run check:verify-env`).

**After any dependency change**, run **`pnpm install --frozen-lockfile`**, **`pnpm run build`**, **`pnpm test`**, and **`pnpm audit --audit-level=critical`**, and commit **`package.json`** and **`pnpm-lock.yaml`** together (exact versions only; no **`^`** / **`~`** on direct deps).

