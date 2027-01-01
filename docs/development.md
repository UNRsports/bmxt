# Development

<a id="development"></a>

## Development


After installing dependencies, start the development build (see **Development startup** below for the full flow).

```bash
pnpm install --frozen-lockfile        # preferred when pnpm-lock.yaml is present
pnpm run dev   
```

`pnpm run dev` runs **`wxt`**: a watch build that updates **`.output/chrome-mv3-dev`**. Keep the terminal process running while you work.

If you change **`shared/manifest/bmxt-codegen.json`**, **`bmxt-sync-wire.json`**, or **`bmxt-snapshot.json`**, run **`pnpm run codegen`** before reloading the extension so generated TypeScript and Rust stay in sync.

<a id="development-startup"></a>

### Development startup (step-by-step)


1. **Install JS dependencies:** **`corepack enable`** (first time), then **`pnpm install --frozen-lockfile`** when **`pnpm-lock.yaml`** is present (preferred). Use **`pnpm install`** only when you are updating dependencies and will refresh the lockfile. **postinstall** runs **`wxt prepare -c hosts/chrome/wxt.config.ts`** (generates **`shared/.wxt/types/`**). See **[pnpm dependencies and security](overview.md#pnpm-dependencies)**.
2. **Rust toolchain (command core):** **`rust-toolchain.toml`** pins **rustc 1.101.0** with `rustfmt`, `clippy`, and `wasm32-unknown-unknown`. `rustup` installs that toolchain on the first `cargo` / `rustc` call in the repo. Then run **`bash scripts/install-wasm-pack.sh`** (pinned **wasm-pack 0.15.2**; CI uses the same). Optional local check: **`cargo test -p bmxt-core`**.
3. **Codegen (when needed):** After editing **`shared/manifest/bmxt-codegen.json`**, **`bmxt-sync-wire.json`**, or **`bmxt-snapshot.json`**, run **`pnpm run codegen`** so TS + Rust generated files match the manifest.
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

<a id="testing-how-to-run"></a>

#### How to run

There are two ways to run the tests:

1. **[Run tests individually](#testing-individual)** — one check or one suite at a time, while you work.
2. **[Run all tests](#testing-full)** — the full gate before you commit or ship, plus the local-only deep checks.

**Prerequisites (once):** `pnpm install --frozen-lockfile`, the pinned Rust toolchain from `rust-toolchain.toml`, `bash scripts/install-wasm-pack.sh`, and `bash scripts/install-e2e-firefox.sh` (see [Development startup](#development-startup)). Local GitHub-equivalent verify is **`pnpm run verify --gh`**: it installs Node **24.24.0** into `~/.cache/bmxt/node/` when needed and puts that binary first on PATH. Plain **`pnpm run verify`** expects that Node already (GitHub CI, or a shell that already selected it). If your shell exports `CARGO_TARGET_DIR`, Cargo and the door e2e use that directory for the `bmxt` binary; unset it to use `target/`.

<a id="testing-individual"></a>

##### 1) Run tests individually

Each command below runs on its own. Run the group that matches what you changed; every command here is also part of [Run all tests](#testing-full) unless it says otherwise.

**A. Static checks** (seconds, no build)

| Command | Checks |
|---------|--------|
| `pnpm run verify:manifest` | `commands` in `bmxt-codegen.json` match Rust `cmd/*.rs` and `registry_table.rs` |
| `pnpm run check:no-fetch` | Extension pages and the service worker do not `fetch()` arbitrary URLs |
| `pnpm run check:generated` | Generated files match `pnpm run codegen` (run `codegen` first after editing a manifest) |
| `pnpm run check:cli-command-io` | The CLI command-result path does not use raw `println!` / `eprintln!` |
| `pnpm run check:security-host-blind` · `check:sync-host-blind` · `check:dispatch-host-blind` | The TS host does not decide security / sync / dispatch meaning itself |
| `pnpm run check:wire-destructive` | Destructive wire operations are sent only on an explicit user declaration (BMXT-WIRE §9.1) |
| `pnpm run check:e2e-dom-reads` | e2e reads DOM text and attributes through `tests/e2e/helpers/dom-read.ts` |
| `pnpm run check:command-surface` | Every manifest command, subcommand and effect is named by a test, a property test, e2e, a Rust test, or `scripts/fixtures/dispatch/effects.json` |
| `pnpm run verify:host-blind` | The TS host does not branch on command names (**not** part of `verify`) |
| `pnpm exec tsc --noEmit` | TypeScript types (needs `pnpm run build:wasm` once for the WASM glue) |

**B. Rust**

| Command | Runs |
|---------|------|
| `cargo fmt --all --check` | Formatting (`cargo fmt --all` fixes it) |
| `cargo clippy --workspace --all-targets -- -D warnings` | Lints; any warning fails |
| `cargo test -p <crate>` | One crate, e.g. `cargo test -p bmxt-gate`. CLI door unit tests use an ephemeral fake door, not `:17653` |
| `cargo test -p <crate> <filter>` | Tests whose name contains `<filter>`, e.g. `cargo test -p bmxt-gate --lib summary` |
| `cargo test -p bmxt-sync-wire --test conformance` | One integration test file |
| `pnpm run fuzz:smoke` | Fuzz harnesses on seeds and deterministic mutations (stable toolchain) |

The crates with tests are listed in `RUST_TEST_PACKAGES` in `scripts/verify.mjs`.

**C. JS/TS unit and property tests** (no browser)

| Command | Runs |
|---------|------|
| `pnpm test` | Every file under `tests/unit/` and `tests/property/` |
| `node --experimental-strip-types --test <file>` | One file, e.g. `tests/property/injected-utf8-parity.property.test.ts` |
| `node --experimental-strip-types --test --test-name-pattern "<text>" <file>` | Only tests whose name matches `<text>` |
| `pnpm run build:wasm` | Builds the WASM core and runs the 12 TS↔WASM boundary tests |

**D. Browser e2e** (headless; build first)

| Command | Runs |
|---------|------|
| `pnpm run build:chrome` → `pnpm run test:e2e:chrome` | All shared e2e suites on Chrome |
| `pnpm run build:firefox` → `pnpm run test:e2e:firefox` | All shared e2e suites on the pinned Firefox **162.0** |
| `BMXT_E2E_BROWSER=chrome node --experimental-strip-types --test-timeout=180000 --test-concurrency=1 --test tests/e2e/<name>.test.ts` | One Chrome e2e file. For Firefox, prefix with `bash scripts/with-e2e-firefox.sh` and set `BMXT_E2E_BROWSER=firefox` |

**E. Door e2e** (a real `bmxt daemon` on `127.0.0.1:17653`)

Prepare once: stop your own resident (`bmxt daemon -close`, or `quit` in a REPL that owns the door), then run `pnpm run build:chrome` and `cargo build -p bmxt-cli`. Point the suites at the fresh binary with `BMXT_E2E_BMXT_BIN=target/debug/bmxt` (or `$CARGO_TARGET_DIR/debug/bmxt`).

| Command | Runs |
|---------|------|
| `pnpm run test:e2e:bridge-relay` | Background CLI bridge work goes through the prompt window's connection (Chrome, then Firefox; needs both builds). Also covers transfers over 64 KiB and cancellation |
| `pnpm run test:e2e:family-mesh` | Two Chrome profiles + daemon: Family mesh A↔B |
| `pnpm run test:e2e:picker-peer` | Family mesh + peer rows in the pickers |
| `pnpm run test:e2e:cli-setup` | `bmxt setup`: claim → 6-digit code → join → settings push |
| `pnpm run test:e2e:security-hold` | BMXt-gate hold: deny / approve with the confirmation code |
| `BMXT_E2E_CLI_PTY_DOOR=1 cargo test -p bmxt-cli --test pty_password` | Terminal password, including the unlock hand-off to the daemon (without the variable, only the cases that need no door run) |

**F. Deep checks** (local only; **not** part of `verify` or CI)

| Command | Runs | Needs |
|---------|------|-------|
| `pnpm run tla` | TLC on every model in `docs/spec/tla/` | Java 11+ |
| `pnpm run kani` | Kani proofs (the heavy proof is skipped) | `cargo install --locked kani-verifier && cargo kani setup` |
| `pnpm run kani -- --heavy` | All proofs, including `date_parts_never_overflow_for_any_millisecond` (about 35 minutes) | same |
| `pnpm run fuzz -- --list` · `pnpm run fuzz -- <target> --time 300` | Coverage-guided fuzzing of one target | nightly, cargo-fuzz, a C++ compiler (`pnpm run fuzz -- --check`) |
| `pnpm run coverage` · `pnpm run coverage -- ts` · `pnpm run coverage -- rust` · `pnpm run coverage -- e2e` | Code coverage of the TS unit / property tests and the Rust tests. `e2e` rebuilds Chrome with source maps, records precise coverage during Chrome e2e, maps it back to `.ts` lines, and merges it with the unit result. Firefox and `.tsx` stay unmeasured. Written to `coverage/` | `pnpm run build:wasm`; for Rust `rustup component add llvm-tools-preview && cargo install --locked cargo-llvm-cov`; `e2e` also needs a Chrome e2e environment |

**What to run after a change**

| Changed | Run at least |
|---------|--------------|
| TS only | `pnpm exec tsc --noEmit` · `pnpm test` |
| Rust crate | `cargo fmt --all --check` · `cargo clippy …` · `cargo test -p <crate>` |
| Manifest (`shared/manifest/*.json`) | `pnpm run codegen` · `pnpm run check:generated` · `pnpm run verify:manifest` · `pnpm run check:command-surface` · the Rust and TS tests of the touched area |
| Wire (`bmxt-sync-wire.json`, fixtures) | the above + `cargo test -p bmxt-sync-wire` · `node --experimental-strip-types --test tests/unit/features/sync/wire-conformance.test.ts` · `pnpm run tla` when receiver rules change |
| Snapshot format (`bmxt-snapshot.json`, fixtures) | the manifest checks + `cargo test -p bmxt-core --test snapshot_conformance` · `node --experimental-strip-types --test tests/unit/features/snapshot/snapshot-conformance.test.ts` |
| File transfer (`file-transfer/`, `file_transfer.rs`) | `cargo test -p bmxt-core file_transfer` · `cargo test -p bmxt-cli file_transfer` · `node --experimental-strip-types --test tests/unit/features/file-transfer/file-transfer.test.ts` · `pnpm run test:e2e:bridge-relay` |
| UI / picker / content script | `pnpm run build:chrome` → `pnpm run test:e2e:chrome` (and Firefox) |
| Family / door / CLI hub | the door e2e (E) |

<a id="testing-full"></a>

##### 2) Run all tests

**Step 1 — full gate (same as CI):**

```bash
pnpm run verify --gh
```

On a machine whose login Node is not **24.24.0**, use `--gh`. GitHub CI already has that Node, so the workflow still runs `pnpm run verify`.

It stops at the first failure. In order it runs:

1. Environment lock: with `--gh`, install the pinned Node and wasm-pack if needed; then install the pinned e2e Firefox and run `check:verify-env` (rustc **1.101.0**, Node **24.24.0**, pnpm **9.15.4**, wasm-pack **0.15.2**, Firefox **162.0**, door `127.0.0.1:17653` free)
2. Static checks: `verify:manifest` → `check:no-fetch` → `check:generated` → `check:cli-command-io` → `check:security-host-blind` → `check:sync-host-blind` → `check:dispatch-host-blind` → `check:wire-destructive` → `check:e2e-dom-reads` → `check:command-surface`
3. Rust: `cargo fmt --all --check` → `cargo clippy --workspace --all-targets -- -D warnings` → `cargo test` for every crate in `RUST_TEST_PACKAGES` → `fuzz:smoke`
4. TS: `build:wasm` (with the WASM boundary tests) → `tsc --noEmit` → `pnpm test`
5. Chrome: `build:chrome` → `test:e2e:chrome` (Chrome for Testing **141.0.7390.78**)
6. Door e2e: `cargo build -p bmxt-cli` → `pty_password` (door case) → `bridge-relay` → `family-mesh` → `picker-peer` → `cli-setup` → `security-hold`
7. Firefox: `build:firefox` → `test:e2e:firefox` → `bridge-relay` on Firefox

Pins live in `scripts/ci-env.json`, `rust-toolchain.toml`, and `.nvmrc`. GitHub CI uses `ubuntu-26.04` and the same pins. Before you start, stop your own resident `bmxt` so the door e2e can run. A busy door fails verify locally and in CI. Success ends with **`verify: ok`**.

**Step 2 — deep checks (local only):**

```bash
pnpm run tla
pnpm run kani
pnpm run kani -- --heavy   # optional, about 35 minutes
pnpm run fuzz -- all --time 300   # optional, 5 minutes per target
pnpm run coverage          # optional, finds code the tests never run
pnpm run coverage -- e2e   # optional, adds Chrome e2e hits; does not launch Firefox
```

**Reading the results**

| Run | Success looks like | Not a failure |
|-----|--------------------|---------------|
| `verify` / `verify --gh` | last line `verify: ok` | — |
| `check:verify-env` | `verify-env: ok …` | — |
| `tla` | `all N model(s) matched the expected outcome` | `… violated as documented`: those models show the counterexample listed in `docs/spec/tla/README.md` on purpose |
| `kani` | `VERIFICATION:- SUCCESSFUL` for each harness, then `all N proof(s) passed` | `aborting path on assume(false)` and `Check N: …` lines are Kani's trace of the paths and checks it explored |
| `fuzz` | `fuzz/logs/latest/summary.txt` says `overall: OK` | — |
| `coverage` | last line `[coverage] ok — …`; details in `coverage/summary.txt` | `branches n/a` for Rust: branch coverage needs a nightly toolchain |

**When a step fails:** fix it, rerun that step on its own from [Run tests individually](#testing-individual), then run `pnpm run verify` again. To see every Rust failure at once instead of stopping at the first crate, use `cargo test -p … --no-fail-fast` with the crates from `RUST_TEST_PACKAGES`.

Test layout and how to add tests: **[`tests/README.md`](../tests/README.md)**.

**Adding a TS unit test:** **`tests/unit/features/<same-path-as-lib>/<name>.test.ts`**, import from **`lib/features/...`** with a **`.ts`** extension. Do **not** colocate `*.test.ts` under `lib/`.

<a id="testing-e2e-coverage"></a>

#### What E2E covers

Shared specs under **`tests/e2e/`** run on both Chrome and Firefox: command smoke (`commands-smoke.test.ts` + `command-matrix.ts`), prompt integrity, CJK caret behavior, pickers, the password vault, and snapshots (`snapshot-collect`, `snapshot-rule`, `snapshot-watch-presence`). Lifecycle details and env vars: **[`tests/README.md`](../tests/README.md)**. Effect-level golden contracts (no browser): **[`scripts/fixtures/dispatch/`](../scripts/fixtures/dispatch/)** — see **[`scripts/fixtures/dispatch/README.md`](../scripts/fixtures/dispatch/README.md)**.

<a id="project-layout"></a>

### Project layout (WXT)

| Path | Role |
|------|------|
| **`shared/entrypoints/background/`** | Service Worker (`index.ts`) — window launch, `runDispatch`, effects |
| **`shared/entrypoints/bmxt/`** | Extension UI page → built as **`bmxt.html`** (`main.tsx` + `index.html`) |
| **`shared/entrypoints/bmxt-nav-overlay.content/`** | Content script on https pages (nav, snapshot watch, snapshot rule picker) |
| **`shared/entrypoints/bmxt-setup.content/`** | `bmxt setup` content script on the door's `/setup` page only |
| **`shared/public/`** | Static assets: **`_locales/`**, **`icon.png`**, **`background-services.js`**, **`bmxt_core_bg.wasm`** (from **`build:wasm`**) |
| **`shared/crates/bmxt-core/`** | Rust/WASM command core (parse, registry, cmd `run`, compound/pipe plan, tabs-picker plan) |
| **`shared/crates/`** (others) | `bmxt-gate`, `bmxt-security`, `bmxt-vault`, `bmxt-sync`, `bmxt-sync-wire`, `bmxt-family`, `bmxt-peer-rtc`, `bmxt-ui-settings`, `bmxt-cli-input`, `bmxt-text`, `bmxt-fuzz` |
| **`shared/lib/wasm/bmxt-core/`** | wasm-pack glue (`bmxt_core.js` + `.wasm`) |
| **`hosts/chrome/`**, **`hosts/firefox/`**, **`hosts/cli/`** | Per-browser WXT configs (+ Firefox AMO kit) and the terminal Family peer — see **[`hosts/README.md`](../hosts/README.md)** · **[Terminal CLI peer](commands/cli.md#terminal-cli-peer)** |
| **`shared/lib/features/`** | Feature modules (see table below) |
| **`tests/`** | JS/TS tests only — unit, property (fast-check), headless WebDriver E2E (see **[Testing](#testing)** and **[`tests/README.md`](../tests/README.md)**). Rust tests stay in **`shared/crates/*`** and **`hosts/cli/`**. |
| **`shared/manifest/bmxt-codegen.json`** | Command registry + Effect schema (single source; run **`pnpm run codegen`**). Templates: **[`shared/manifest/templates/README.md`](../shared/manifest/templates/README.md)** |
| **`shared/manifest/bmxt-sync-wire.json`**, **`bmxt-snapshot.json`** | Family wire and snapshot format specs with their fixture folders (run **`pnpm run codegen`**) |
| **`scripts/fixtures/dispatch/`** | Golden Effect contracts for WASM `run` — **[`README`](../scripts/fixtures/dispatch/README.md)** |
| **`pnpm-lock.yaml`** | Lockfile — install with **`pnpm install --frozen-lockfile`** |
| **`site/`** | GitHub Pages — privacy policy (`index.html`), welcome page (`welcome.html`, `welcome-content.json`, `welcome/` images) |
| **`docs/`** | Project documentation (command reference, architecture, development) |
| **`.output/`** | Build output (gitignored): **`chrome-mv3`**, **`firefox-mv3`**, zips from **`package`** / **`package:chrome`** / **`package:firefox`** (`bmxt-<ver>-chrome.zip`, `bmxt-<ver>-firefox.zip`) |

**Build scripts:** **`pnpm run build`** builds **both** Chrome and Firefox (wasm once). Prefer **`build:chrome`** / **`build:firefox`** for a single target. **`package`** zips **both**; **`package:chrome`** / **`package:firefox`** zip one host. **`verify`** runs **`build:chrome`** and Chrome e2e, then later **`build:firefox`** and Firefox e2e. **`postinstall`** runs **`wxt prepare -c hosts/chrome/wxt.config.ts`**. WASM binary budget: **≤ 2048 KiB (2 MiB)** (`scripts/build-wasm.mjs` / `benchmark:launch`) — a project ceiling against unnoticed growth, not a browser or store limit.

<a id="main-sources"></a>

### Main Sources

- `entrypoints/bmxt/main.tsx` — Extension page entry (thin wrapper around `BmxtTerminal`)
- `entrypoints/bmxt-nav-overlay.content/` — Content script on https pages
- `bmxt-ui.css` — Window styles under `shared/` (imported from `entrypoints/bmxt/main.tsx`)
- `lib/features/bmxt-window/` — Main BMXt window UI (`bmxt-terminal.tsx`, session log/history hooks, etc.)
- `lib/features/cli-setup/` — `bmxt setup` extension side (claim, setup session, settings receiver, pre-setup backup)
- `lib/features/side-picker/` — Shared side-column picker UI (panels, keyboard kernel, wrappers, **`tree/`** for bookmark/history)
- `lib/features/bookmark/` — Bookmark list / tree picker / send (`bookmark-picker-wrapper.tsx`, fold state, `submitConstructedLine` actions)
- `lib/features/history/` — History list / tree picker (`history-picker-wrapper.tsx`, month→day→visit fold)
- `lib/features/release-notes/release-notes.json` — In-app upgrade banner text (keys must match `package.json` `version`)
- `lib/features/welcome/` — Welcome tab URL builder and update hook (opens hosted **`site/welcome.html`**; content lives under **`site/`** only)
- `lib/features/support/` — In-window support links (GitHub repository / NotebookLM manual; friendly labels; open in a normal browser tab)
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
- `lib/features/snapshot/` — Markdown snapshots (`snapshot -save`, `-watch`, `-scan`, `-read`, capture rules, `--open-url` / `--open-file`), IndexedDB storage (`snapshot-db.ts`) with Vault / external / CLI bridge mirrors, **`search -list --snapshot`**
- `lib/features/file-transfer/` — Chunked CLI file transfer (queue, progress, cancellation); Rust `crates/bmxt-core/src/file_transfer.rs`, CLI `hosts/cli/src/file_transfer.rs`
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
- `lib/features/sync/bus/apply-remote-dom-list.ts` / `apply-remote-nav-control.ts` / `apply-remote-probe-capabilities.ts` / `apply-remote-snapshot.ts` — peer RPC handlers for CLI §17 and remote snapshots
- `lib/features/command-line/pipe/` — pipe (`|`) chains and closed consumer registry
- `lib/features/command-line/compound/` — list operators (`&&` / `||` / `;`), exit status (`EXIT_*`), sequential execution
- `lib/features/job/` — Per-scope **`JobRunner`**, cancel handles, optional in-memory audit log (`job-audit-memory`)
- `lib/features/nav/` — Nav overlay feature package
- `lib/features/translate/` — Translation assist (`translate -on` / `-off` / `-setting`, `translation-pair.ts`)
- `lib/features/setting/` — UI settings picker (`setting -list`, `appearance.ts`, `settings-export.ts`, `settings-external-storage.ts`, `settings-bundle-layout.ts`, `settings-bridge-storage.ts`, `storage-bridge-client.ts`, `cli-relay.ts`, `log-level.ts`)
- `lib/features/security/` — BMXt-gate host, password vault, approval holds, read grants, audit log, `[sync]` activity
- `lib/features/prompt-link/` — Relay from the background to the prompt window that owns connections
- `lib/features/prompt-log/` — Log archive and `setting -log-export`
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
| **👉️GitHub** | `https://github.com/UNRsports/bmxt` |
| **👉️マニュアルサポート（notebookLM）** | NotebookLM notebook (`https://notebook.google.com/notebook/…`) |

EN labels: **👉️ GitHub** / **👉️ Manual support (NotebookLM)**. Distinct from **`aboutbmxt`** (GitHub Pages welcome history).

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

