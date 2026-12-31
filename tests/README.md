# tests/

EN: All **JS/TS** automated tests for BMXt live under this directory (not under `lib/` or the repo root).
JA: BMXt の **JS/TS** 自動テストはすべてこのディレクトリ配下に置く（`lib/` やリポジトリ直下には置かない）。

## Layout / 構成

| Path | Role |
|------|------|
| **`unit/features/`** | Node.js `node:test` unit tests. Mirrors `lib/features/` paths. |
| **`unit/scripts/`** | Unit tests for `scripts/` helpers (`.test.mjs`). |
| **`property/`** | Property-based tests via **fast-check** + `node:test` (includes **TS↔WASM boundary** random-input suites). |
| **`e2e/`** | Headless **WebDriver** extension E2E (`selenium-webdriver`). |

## Rust / WASM (not under this directory) / Rust・WASM（このディレクトリ外）

**Policy:** Rust tests stay inside each crate under **`shared/crates/<crate>/`** and **`hosts/cli/`**. They are **intentionally not** colocated under repo-root **`tests/`**. This is the supported layout.

| Kind | Location | Why |
|------|----------|-----|
| **Unit** (`#[cfg(test)]`) | **`<crate>/src/**/*.rs`** | Cargo unit tests live next to the code they exercise (including private items). |
| **Integration** | **`<crate>/tests/`** (e.g. `bmxt-core/tests/dispatch_effects.rs`) | Cargo discovers integration tests only as `{package}/tests/` beside that crate’s **`Cargo.toml`**. |
| **Property** (`proptest`, todo §39.B1) | `mod properties` in the same files | gate `step` (random event sequences: only an accepted approval with the shown code runs, unique hold ids, state JSON round-trip, expiry), Family `ReplayGuard` (reference table), sync dialogue (total, never turn + call), compound parser / operators |
| **Kani proofs** (todo §39.D) | `#[cfg(kani)] mod proofs` | envelope expiry / date parts (`bmxt-family`; date parts is **heavy**, about 35 min, run with `pnpm run kani -- --heavy`), `settings_apply` chunk bounds (`bmxt-sync-wire`), compound operators (`bmxt-core`). Each proof checks an `assert_*_properties` function that `cargo test` also runs on edge values. The compound **parser** is checked by `cargo test` over every line of up to 4 special characters, not by Kani (CBMC runs out of memory) |
| **CLI terminal password** (todo §39.F) | `hosts/cli/tests/pty_password.rs` (dev-dependency `portable-pty`, Unix) | password typed in a pseudo-terminal: create (too short → mismatch → set), too many wrong passwords, and with `BMXT_E2E_CLI_PTY_DOOR=1` unlock → `daemon -start` hands the keys to the daemon. The password never appears on screen, in `config.json` or `daemon.log` |

- **EN:** Do **not** move Rust tests into this `tests/` tree. `pnpm test` does not run them. **`pnpm run verify`** runs `cargo fmt --check`, `cargo clippy --workspace --all-targets -D warnings` and `cargo test` for every member with tests (`RUST_TEST_PACKAGES` in `scripts/verify.mjs`: core, sync-wire, family, security, vault, gate, sync, ui-settings, peer-rtc, cli). Kani is **local only**: `pnpm run kani` (install once: `cargo install --locked kani-verifier && cargo kani setup`).
- **JA:** Rust テストをこの `tests/` へ移さない。`pnpm test` の対象外。**`pnpm run verify`** が `cargo fmt --check`・`cargo clippy --workspace --all-targets -D warnings`・テストを持つ全メンバーの `cargo test`（`scripts/verify.mjs` の `RUST_TEST_PACKAGES`）を実行する。Kani は**ローカル専用**: `pnpm run kani`（長い証明は `-- --heavy`。初回のみ `cargo install --locked kani-verifier && cargo kani setup`）。

## Model checking (TLA+) / モデル検査（TLA+）

- **EN:** BMXT-WIRE/2 receiver rules are modelled in **`docs/spec/tla/`** (`BmxtWireL3` = §4.2 idempotency vs. §6.5, `BmxtWireDisconnect` = §4.3 disconnect norms, `BmxtNavLease` = §6.2 lease incl. a late `apply_typing`). `pnpm run tla` runs TLC on every config and fails unless each result matches the table in `docs/spec/tla/README.md` (models of the current text **must** show the documented counterexample; fixed models must pass). Local only; needs Java 11+; the TLA+ tools jar is cached in `.cache/tla/` and checked against a pinned SHA-256.
- **JA:** BMXT-WIRE/2 の受信側の規則を **`docs/spec/tla/`** にモデル化した（`BmxtWireL3` = §4.2 冪等性と §6.5、`BmxtWireDisconnect` = §4.3 切断時の規範、`BmxtNavLease` = §6.2 リース（遅れて届く `apply_typing` を含む））。`pnpm run tla` は全設定で TLC を実行し、`docs/spec/tla/README.md` の表と結果が一致しなければ失敗する（現行の文面のモデルは記載どおりの反例を**出すべき**、修正案のモデルは成立すべき）。ローカル専用。Java 11 以上。jar は `.cache/tla/` に置き、固定した SHA-256 で照合する。

## Fuzzing / ファジング

Harness bodies live in **`shared/crates/bmxt-fuzz/src/targets.rs`** (one target per external-input boundary: sync wire, Family invite / handshake / envelope / setup claim, UI settings, command line, CLI payloads). The same functions run in two modes:

| Mode | Command | Toolchain | Where |
|------|---------|-----------|-------|
| Smoke (seeds + deterministic mutations) | `pnpm run fuzz:smoke` | stable | part of `pnpm run verify` / CI |
| Coverage-guided (cargo-fuzz / libFuzzer) | `pnpm run fuzz -- <target> [--time <sec>] [--jobs <n>]` | nightly | **local only** |

- **EN:** `pnpm run fuzz -- --list` lists targets; `pnpm run fuzz -- all --time 300` runs each for 5 minutes. Prerequisites (`pnpm run fuzz -- --check`): `rustup toolchain install nightly`, `cargo install cargo-fuzz`, and a C++ compiler (libFuzzer is compiled from source). Corpus / crash artifacts stay under `shared/crates/bmxt-fuzz/fuzz/` (git-ignored).
- **JA:** `pnpm run fuzz -- --list` でターゲット一覧、`pnpm run fuzz -- all --time 300` で各 5 分ずつ実行。前提（`pnpm run fuzz -- --check`）は nightly・cargo-fuzz・C++ コンパイラ（libFuzzer をソースからビルドするため）。コーパスとクラッシュ入力は `shared/crates/bmxt-fuzz/fuzz/` 配下（git 管理外）。
- **Linker / リンカ:** on Linux the launcher sets `CARGO_TARGET_<host>_LINKER=cc` for fuzz runs only, because custom linkers from `~/.cargo/config.toml` (e.g. zig cc) cannot link the sanitizer runtime; export the variable yourself to override. / Linux ではファジング実行時のみホストのリンカを `cc` に固定する（zig cc 等はサニタイザのランタイムをリンクできない）。環境変数を自分で指定すればそちらが優先。
- **Overnight / 長時間実行:** `pnpm run fuzz -- all --time 3600 --jobs 4 --keep-going`
  - `--time` caps each target (`-max_total_time`). / ターゲットごとの上限時間。
  - `--keep-going` uses libFuzzer fork mode (`-fork=<jobs> -ignore_crashes=1 -ignore_timeouts=1 -ignore_ooms=1`): a crash does not stop the target, and a crashing target never stops the next one. / 最初のクラッシュで止まらない（他ターゲットも続行）。
  - Output is tee'd to `fuzz/logs/<run-id>/<target>.log`; `fuzz/logs/latest/summary.txt` gives the morning verdict (`overall: OK` or `ATTENTION`), execs per target, and crash inputs grouped by panic site (replayed on the stable harness), each with reproduce / promote commands. Exit code: 0 OK, 1 crash/error, 130 interrupted. / ログは `fuzz/logs/<run-id>/`、朝は `fuzz/logs/latest/summary.txt` だけ見れば判定できる（panic 発生箇所ごとに集約、再現・取り込みコマンド付き）。
- **Regression inputs / 回帰入力:** `pnpm run fuzz -- --promote <artifact> [--target <name>] [--name <file>]` copies a crash input to `shared/crates/bmxt-fuzz/regressions/<target>/` (committed) and runs `cargo test -p bmxt-fuzz --test regressions`, which replays every file there on stable (so CI / `verify` keep it fixed). Fix the bug until that test passes, then commit the file. / クラッシュ入力を `regressions/<target>/` へ取り込み、通常の `cargo test`（verify / CI）で再発を防ぐ。修正してテストが通ったらファイルをコミットする。
- New target: add a function + `TARGETS` entry + seeds (`seeds.rs`) + `fuzz/fuzz_targets/<name>.rs` + `[[bin]]` in `fuzz/Cargo.toml` (`tests/registry.rs` checks the sync).

## Code coverage / コードカバレッジ

- **EN:** `pnpm run coverage` measures TypeScript with Node's built-in coverage and Rust with cargo-llvm-cov. It is **local only** and has no pass mark unless you add `--min-lines <percent>`. `-- ts` or `-- rust` measures one language; `-- e2e` rebuilds Chrome with source maps (`BMXT_COVERAGE_SOURCEMAP=1`), runs Chrome e2e with precise coverage, maps the hits back to `.ts` lines and merges them with the unit TypeScript result. Default coverage stays TypeScript + Rust and does not launch a browser. `--top <n>` sets how many files are listed. Output: `coverage/summary.txt`, `coverage/summary.json`, `coverage/{ts,rust,e2e}/` and `coverage/rust/html/`.
  - TypeScript covers `shared/lib/features` and `shared/entrypoints`. Files the tests never load count as uncovered lines; function and branch figures cover loaded files only. Files holding only types or re-exports are skipped. Unit tests resolve extensionless imports and JSON with `tests/unit/helpers/register-ts-hook.mjs`.
  - Rust covers the workspace. Inline `#[cfg(test)]` code is part of the figures, and branch coverage is not measured on stable. On Linux the linker is pinned to `cc` for this run, as for fuzzing.
  - `pnpm run coverage -- e2e` also writes source maps for `background-services.js`, so service-worker hits map back to `.ts`. Content scripts run on https pages and stay outside this pass.
  - `pnpm run check:command-surface` fails when a manifest command, subcommand or effect is not named by a test corpus. `run_line` never emits `search_bookmark`, `search_history`, `search_page`, `search_snapshot`, `bookmark_list` or `tabs_list`; those kinds are covered by the dispatch unit tests.
  - Not measured by default: browser e2e, `.tsx` files, generated code and the `bmxt-fuzz` harness crate. Firefox e2e coverage and `.tsx` remain a later step.
- **JA:** `pnpm run coverage` は TypeScript を Node 標準の機能で、Rust を cargo-llvm-cov で測る。**ローカル専用**で、`--min-lines <パーセント>` を付けない限り合格ラインはない。`-- ts` か `-- rust` で片方だけ測り、`-- e2e` は Chrome をソースマップ付き（`BMXT_COVERAGE_SOURCEMAP=1`）で作り直し、Chrome e2e の precise coverage を `.ts` の行へ戻して unit の結果と合算する。既定の計測は TypeScript と Rust のままで、ブラウザは起動しない。`--top <n>` で一覧のファイル数を変える。出力は `coverage/summary.txt`・`coverage/summary.json`・`coverage/{ts,rust,e2e}/`・`coverage/rust/html/`。
  - TypeScript の対象は `shared/lib/features` と `shared/entrypoints`。テストが一度も読み込まないファイルは未実行の行として数え、関数と分岐の値は読み込んだファイルだけが対象。型や再エクスポートだけのファイルは除く。unit テストは `tests/unit/helpers/register-ts-hook.mjs` で拡張子なしの import と JSON を解決する。
  - Rust の対象はワークスペース全体。同じファイル内の `#[cfg(test)]` のコードも値に含まれ、stable では分岐カバレッジを測らない。Linux では fuzz と同じく、この実行だけリンカを `cc` に固定する。
  - `pnpm run coverage -- e2e` は `background-services.js` のソースマップも出し、Service Worker の実行を `.ts` へ戻す。https ページ上の content script はこの計測の外。
  - `pnpm run check:command-surface` は、マニフェストのコマンド、サブコマンド、効果がテストのどれにも書かれていなければ失敗する。`run_line` は `search_bookmark`・`search_history`・`search_page`・`search_snapshot`・`bookmark_list`・`tabs_list` を出さないので、それらは dispatch の unit テストで確かめる。
  - 既定で測らないもの: ブラウザの e2e、`.tsx`、生成コード、`bmxt-fuzz` ハーネスのクレート。Firefox の e2e カバレッジと `.tsx` は次の段の検討とする。

## Commands / コマンド

Step-by-step manual (run tests individually / run all tests): **[docs/development.md → How to run](../docs/development.md#testing-how-to-run)** · **[docs/ja/development.md → 実行方法](../docs/ja/development.md#testing-how-to-run-ja)**.

```bash
pnpm test                 # JS/TS unit + property (glob under tests/)
pnpm run test:e2e:chrome  # WebDriver Chrome headless (requires pnpm run build:chrome)
pnpm run test:e2e:firefox # WebDriver Firefox headless (requires pnpm run build:firefox)
pnpm run test:e2e:all     # Chrome then Firefox
pnpm run test:e2e:picker-peer    # Family mesh + peer picker (BMXT_E2E_PICKER_PEER=1; needs free :17653 + bmxt)
pnpm run test:e2e:bridge-relay   # Chrome + Firefox: watch → CLI bridge through the prompt (needs free :17653 + bmxt)
pnpm run test:e2e:security-hold  # BMXt-gate hold approval between two browsers (BMXT_E2E_SECURITY_HOLD=1; needs free :17653 + bmxt)
cargo test -p bmxt-core   # Rust (one crate; verify runs every member with tests)
pnpm run fuzz:smoke       # stable fuzz smoke (all targets; also in verify)
pnpm run fuzz -- <target> # nightly cargo-fuzz, local only (see Fuzzing above)
pnpm run tla              # TLC on docs/spec/tla/ models, local only (Java)
pnpm run kani             # Kani proofs, local only (cargo-kani); add `-- --heavy` for the long ones
pnpm run coverage         # TS + Rust code coverage, local only; add `-- ts`, `-- rust`, or `-- e2e`
pnpm run check:command-surface  # every manifest command, subcommand and effect is named by a test
pnpm run verify --gh      # full CI gate on a local machine (pinned Node 24.24.0)
pnpm run verify           # full CI gate when Node is already 24.24.0; includes check:command-surface, pnpm test, and cargo test for every crate with tests
```

`pnpm run verify` runs `check:command-surface`, `pnpm test`, and `cargo test` for `bmxt-core` (including `tests/command_surface.rs`), `bmxt-cli`, `bmxt-security`, `bmxt-vault`, `bmxt-gate`, and `bmxt-sync`. Those steps do not need port `17653`. `pnpm run coverage`, `pnpm run coverage -- e2e`, and `pnpm run fuzz -- all --time 300` stay outside `verify`.
/ `pnpm run verify` は `check:command-surface`、`pnpm test`、`bmxt-core`（`tests/command_surface.rs` を含む）· `bmxt-cli` · `bmxt-security` · `bmxt-vault` · `bmxt-gate` · `bmxt-sync` の `cargo test` を実行する。これらはポート `17653` を使わない。`pnpm run coverage`、`pnpm run coverage -- e2e`、`pnpm run fuzz -- all --time 300` は `verify` の外。

`pnpm run verify` runs the **door e2e suites** (`bridge-relay` on both browsers, `family-mesh`, `picker-peer`, `cli-setup`, `security-hold`, and the door case of `hosts/cli/tests/pty_password.rs`) only when `127.0.0.1:17653` is free (stop a local `bmxt` resident first). Skipped suites are listed at the end; in CI (`CI=true`) any skip fails verify.
/ `pnpm run verify` は `127.0.0.1:17653` が空いているときだけ **door を使う e2e**（両ブラウザの `bridge-relay`・`family-mesh`・`picker-peer`・`cli-setup`・`security-hold`）を実行する（先にローカルの常駐 `bmxt` を止める）。スキップしたスイートは最後に一覧表示し、CI（`CI=true`）ではスキップがあれば失敗する。

## E2E (WebDriver) / E2E（WebDriver）

| | Chrome | Firefox |
|--|--------|---------|
| Driver | ChromeDriver + **Chrome for Testing** (not branded Chrome) | geckodriver → Marionette (`--allow-system-access`) |
| Mode | **`--headless=new`** (always) | **`-headless`** (always) |
| Extension load | `--load-extension` on unpacked `.output/chrome-mv3` | `installAddon(..., temporary)` on `.output/firefox-mv3` |
| Shell page | `driver.get(chrome-extension://…/bmxt.html)` | Chrome-context `openTrustedLinkIn(moz-extension://…)` (Navigate is blocked) |

- Host switch: **`BMXT_E2E_BROWSER=chrome|firefox`**
- Specs: **`tests/e2e/*.test.ts`** (shared); BMXt UI helpers in **`harness.ts`**
- Lifecycle (launch / origin / open·reload extension page): **[webxdriver](https://github.com/UNRsports/webxdriver)** `v0.1.0` (`launchExtensionSession`, …)
- Scripts use **`--test-concurrency=1`** so suites do not launch browsers in parallel
- Each suite keeps **one** browser session (Firefox Marionette is unstable under per-test relaunch)
- Drivers are fetched by **Selenium Manager** (no separate `test:e2e:install`)
- Suites: command smoke (`commands-smoke.test.ts` + `command-matrix.ts`), prompt integrity (`prompt-integrity.test.ts`), CJK caret (`prompt-cjk.test.ts`), **picker detail** (`picker-shared.test.ts` · `picker-adapters.test.ts` · opt-in `family-mesh.test.ts` / `picker-peer.test.ts`) — todo **§26–§27**; opt-in **setup wizard** (`cli-setup.test.ts`, `pnpm run test:e2e:cli-setup`; daemon `/setup` page → claim → 6-digit code → join → settings push; needs free :17653) — todo **§33**; **security** (todo §39.A4): `security-vault.test.ts` (both browsers: password set / unlock / cancel in the masked field, never echoed to log, history or mirror) and opt-in `security-hold.test.ts` (two Chrome + door: deny never runs; approve → minutes → masked password → a wrong confirmation code runs nothing → the shown code runs the request); **snapshots**: `snapshot-collect.test.ts` (inner scroller, `dom -list --paths`, `snapshot -scan`), `snapshot-rule.test.ts` (capture rules), `snapshot-watch-presence.test.ts` (watches follow the prompt window), and opt-in `bridge-relay.test.ts` (Chrome + Firefox: bridge mirroring through the prompt's connection). Locale-independent text checks use `helpers/i18n.ts` (EN + JA from the product i18n JSON). Read DOM text and attributes through `helpers/dom-read.ts` (`pnpm run check:e2e-dom-reads`)

### Picker e2e contract (todo §26) / picker e2e 契約

| Topic | Contract |
|-------|----------|
| Multi-select (tabs) | **`Tab`** toggles mark; **`Shift+↑/↓`** range — **not** Space |
| Multi-select (bookmark/history tree) | **`Space`** marks (homogeneous kinds) |
| search / dom / setting | Highlight only — **no mark model**. E2E representative: **setting**. search/dom no-mark = **unit** (`tests/unit/features/picker/single-family-no-mark.test.ts`) because `\| picker` waits on `ListResult` |
| Focus | `.bmxt-tab-picker-filter-ime` is `pointer-events: none` — script focus + keydown dispatch (Tab-safe) |
| Selectors | `--hi` / `--marked` · remote rows via title `[deviceName]` (no `data-remote`) |
| Close column | Prefer `*-exit -list` (Esc may only move focus) |
| Peer | Dual Chrome + Family; enable with **`BMXT_E2E_PICKER_PEER=1`** / `pnpm run test:e2e:picker-peer` (part of verify when the door is free) |
| Helpers | **`tests/e2e/helpers/picker.ts`** · **`tests/e2e/helpers/family-mesh.ts`** · **`tests/e2e/helpers/cli-setup.ts`** (hub rpc with the door token) |

### Family mesh e2e contract (todo §27) / Family mesh e2e 契約

| Topic | Contract |
|-------|----------|
| Family “create” | **Vault inject** (todo §36): one vault is created with the product WASM (`createMeshVault`) and written to CLI `~/.config/bmxt/config.json` (`vault`) under a temporary **`HOME`**, and to Chrome `bmxt_security_vault_v1` + unlocked state `bmxt_security_unlocked_v1` (session) — not the UI wizard or the password panel |
| Daemon unlock | `startMeshDaemon` spawns `bmxt daemon run` and writes the unlocked keys line to its stdin (the same one-shot hand-off `daemon -start` uses after a terminal password); no password reaches the CLI |
| Grants | `seedSecurityGrants` writes MAC'd documents (`{version:2, peers, mac}` · `{v:2, grants, mac}` · roster `mac` over `{deviceId: "browser"\|"unknown"}`) with the vault `grants` key |
| Connect path | **localhost door** (`127.0.0.1:17653`) via product `tryLocalhostDoor` — not clipboard SDP; **MCP/LLM not required** |
| Topology | Isolated-HOME `bmxt daemon` + dual Chrome (A/B), same vault (`familyId` / seed inside), distinct `deviceId` |
| Asserts | `sync -status` / `sync -ping` · prompt `--device` activate/close · `--peers` picker mark/close |
| Gate | Opt-in (`BMXT_E2E_FAMILY_MESH=1` / `BMXT_E2E_PICKER_PEER=1`); door must be **free**; `BMXT_E2E_BMXT_BIN` optional (PATH `bmxt` preferred over stale `target/release`) |
| Env | Isolated `HOME` **and** `XDG_CONFIG_HOME=$HOME/.config` (CLI uses `dirs::config_dir`; HOME alone is not enough on CI) |
| Build | Requires a **current** `pnpm run build:chrome` and a **`bmxt` binary** (`cargo build -p bmxt-cli`; `pnpm run verify` builds debug and sets `BMXT_E2E_BMXT_BIN` before mesh e2e) |
| Crypto fixtures | `scripts/cli-peer/` / `_context/cli-peer/fixtures/` stay **unit/wire** — not live SDP orchestration |

Do **not** drive the extension picker via CLI `dom`/`nav` or Playwright.

## Adding tests / テスト追加

- **Unit (TS):** add `tests/unit/features/<same-path-as-lib>/<name>.test.ts` and import production modules from `lib/features/...` with a `.ts` extension.
- **Property:** add `tests/property/<name>.property.test.ts` using `fast-check` (`fc.assert` / `fc.property`). Boundary suites: `utf16-utf8-offset.property.test.ts`, `wasm-boundary.property.test.ts` (needs built `lib/wasm/bmxt-core/bmxt_core_bg.wasm`). State machines (todo §39.B2): `idempotency-cache.property.test.ts` and `nav-remote-lease.property.test.ts` drive the real module beside a reference model with `fc.commands` / `fc.modelRun` (lease timers via `node:test` `mock.timers`). Copies of shared code inside injected functions (todo §40.4): `injected-utf8-parity.property.test.ts` runs each self-contained UTF-8 counter against `format/utf8-text.ts` with fake `document` / `window` / `XMLHttpRequest` / `location`; use `size: "max"` so long inputs actually reach the byte limits. Node strips types only, so write explicit class fields (no constructor parameter properties).
- **E2E:** add `tests/e2e/<name>.test.ts` using **`harness.ts`** (runs on both browsers via the scripts above).
- **E2E command smoke:** add a row to `tests/e2e/command-matrix.ts` (`id`, `line`, `assert`, optional `tags` / `expectContains`). Assertions: `usage` | `log_ok` | `log_or_empty` | `picker` | `cleared` | `help_text`. Prefer locale-stable substrings (`usage:`, `error:`). Tag `needs_https` when content scripts / page tabs are required. Do **not** explode into full flag/compound combinatorics.
- **E2E prompt integrity:** add cases to `tests/e2e/prompt-integrity.test.ts` for UI breakage classes (wipe, busy, picker, history, focus) — not command matrices. Reuse `tests/e2e/helpers/` and `harness.ts`.
- **E2E picker detail (§26):** extend `picker-shared.test.ts` / `picker-adapters.test.ts` / `helpers/picker.ts`.
- **E2E Family mesh (§27):** extend `helpers/family-mesh.ts`, `family-mesh.test.ts`, `picker-peer.test.ts` behind `BMXT_E2E_PICKER_PEER` (vault inject + door; not MCP).
- **Rust:** add `#[cfg(test)]` modules under `<crate>/src/`, or integration files under `<crate>/tests/` — **not** under this directory. A new crate with tests goes into `RUST_TEST_PACKAGES` in `scripts/verify.mjs`. CLI unit tests that exercise `/v1/hub/rpc` and `/v1/exec` bind an ephemeral `127.0.0.1:0` fake door; they do not bind the resident port `17653`. Storage-bridge and snapshot-file tests pass a temporary config directory and record a fake peer browser on an empty hub. Live WebRTC peers stay in the family-mesh e2e.
- **JA:** Rust のテストは `<crate>/src/` の `#[cfg(test)]` か `<crate>/tests/` に置く。`/v1/hub/rpc` と `/v1/exec` の CLI 単体テストは `127.0.0.1:0` の偽 door を使い、常駐ポート `17653` は bind しない。storage bridge と snapshot file のテストは一時の設定ディレクトリと、空ハブ上の偽の peer browser を使う。生きた WebRTC peer は family-mesh e2e に任せる。

Do **not** put `*.test.ts` next to production files under `lib/`.
Do **not** reintroduce Playwright-based e2e or root-level `playwright.config.ts`.
Do **not** relocate Cargo tests into this `tests/` directory.
