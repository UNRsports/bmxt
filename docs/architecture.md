# Command execution architecture

<a id="command-execution-architecture"></a>

## Command Execution Architecture (Current)


**Authoritative lists** live in **`manifest/bmxt-codegen.json`** (`commands[]`, `effects[]`, **`uiActions[]`**). **`pnpm run codegen`** regenerates TS metadata (`registry/table.gen.ts`, `effect-types.ts`, `ui-action-types.ts`, `apply-dispatch.gen.ts`, completion helpers) **and** Rust tables (`crates/bmxt-core/src/generated/` including **`ui_action.rs`**). Built-in command **`run`** logic is in **`crates/bmxt-core/src/cmd/*.rs`**. Chrome effects are applied in **`lib/features/dispatch/handlers/effects/`**. Host IR contract: **`bmxt-host/2`** (generic UiAction primitives; see `lib/features/command-line/inter-command/`). Command-name semantic branches in the TS host are gated by **`pnpm run verify:host-blind`**.

**Rust core first; pickers only build command lines.** New command behavior goes into the Rust core first (`crates/bmxt-core`: parsing, validation, the `HostEffect` / `UiAction` plan, and selection decisions), as far as the spec allows. The typed command is the source of truth and behaves the same from the prompt, pipes and `bmxt exec` / MCP. A picker only builds that command line (`lib/features/picker/build-picker-command-line.ts`) from Rust's answers and submits it; it adds no decisions or browser / sync calls of its own unless a GUI constraint (keys, focus, IME, scroll, layout, live rows) makes that unavoidable, in which case the reason is stated in a code comment and in `_context/todo.md`. Example: the Family pull is `tab -pull`, which the tab picker only assembles. Rule file: `.cursor/rules/rust-core-first-picker-builds-lines.mdc`.

**Host / extension URL boundary**

| Layer | Owns |
|-------|------|
| **Core (WASM + shared TS)** | `HostEffect` / plans — browser-agnostic |
| **Host adapters** | `chrome.*` (Chromium) and Firefox (`browser.*` / `chrome.*`) via the same IR (**since 0.8.7**) |
| **Extension page URLs** | **`lib/features/extension-url/`** — `chrome-extension:` **and** `moz-extension:`. Prefer **`chrome.runtime.getURL`** / **`browser.runtime.getURL`** at runtime; use **`extensionPageUrl` / `parseExtensionPageUrl`** in trust checks, E2E, and tests (do **not** hard-code `chrome-extension://…`). |
| **Privileged SW messages** | **`isTrustedBmxtUiSender`** (`lib/features/extension-permissions/`) — allowlists `bmxt.html` on either extension protocol |

**Runtime boundary**

```
prompt / RUN_CMD
  → ensureBmxtCore()  (lazy WASM init; budget: bmxt_core_bg.wasm ≤ 2048 KiB)
  → run(line, locale) / classify  (Rust WASM)
  → { ty: lines | effects | ui | msgs }
       msgs → TS expand-msgs (+ optional promptPrefix → setContinuationPrompt)
       effects → applyHostEffects (SW) or RUN_CMD round-trip
       ui → applyUiAction (React host; opaque kinds only — no grammar re-parse)
```

<a id="prompt-semantics-sot"></a>

### Prompt semantics (Rust SoT)

**Current status (see `_context/todo.md` §14):** Phase **A**–**D** are **done**. Fixed-token Tab/IME content comes from WASM **`complete(line, cursor)`**; compound eligibility from WASM **`compound_segment_eligibility`**. Host keeps live UI overlays (`dom -list` remaining options, page-active modes, IME filter UX). **`manifest/bmxt-candidate.json`** is a **design/validate catalog** (not the fixed-token runtime engine).

| Owner | Responsibility |
|-------|----------------|
| **Rust (WASM)** | usage/error **keys**, Enter **continuation** (`msgs.promptPrefix`), incomplete `-setting` plans, **`complete`**, compound eligibility, help section key lists, any prompt-facing *choice* of what to show |
| **TypeScript** | `expand-msgs` / React paint, opaque `applyUiAction`, host `handlers/effects/*` (Chrome / Firefox adapters) |
| **Host-only OK** | Live UI state (picker open/closed, current page-active / translate pair tokens via sentinels), host list row data / outcome→msgs mapping, IME *filter* UX |

**Enter continuation:** lone first token (e.g. `tab`) → Rust `msgs` + `promptPrefix: "tab "` → host `setContinuationPrompt`. Generated `continuationPromptAfterLoneFirstToken` remains for **IME helpers** only — not for Enter or compound eligibility.

**Incomplete `-setting`:** e.g. `tab -setting` / `dom -setting` / `translate -setting` → msgs + prefix; complete apply → UiAction with fields (`tabs_setting` `{ mode }`, `dom_setting` `{ mode }`, `translate_setting` `{ pair }`). Map: **`_context/map_command.csv`**. Inter-command channels: **[Inter-command vocabulary](#inter-command-vocabulary)**.

**Tab / IME fixed tokens:** WASM **`complete(line, cursor)`** (tiers 1–3 from codegen subcommands). `resolveImeTokenPicker` calls it when WASM is ready and applies host filter UX + live overlays. **Caret offsets (since 0.8.3):** the JS prompt uses **UTF-16** indices; Rust/`complete` uses **UTF-8** byte offsets — the host converts via **`lib/features/bmxt-core/utf16-utf8-offset.ts`** before calling WASM (avoids wiping CJK prompt text).

**Develop Rust/WASM:** install stable Rust + `wasm32-unknown-unknown` + **wasm-pack** (`bash scripts/install-wasm-pack.sh`, pins **0.15.2**; see [wasm-pack](https://wasm-bindgen.github.io/wasm-pack/)). Then **`pnpm run build:wasm`** (also runs before `dev` / `build` / `package`). Unit tests: **`cargo test -p bmxt-core`**. Golden Effect contracts: **[`scripts/fixtures/dispatch/effects.json`](../scripts/fixtures/dispatch/effects.json)** — notes in **[`scripts/fixtures/dispatch/README.md`](../scripts/fixtures/dispatch/README.md)**.

The tab picker’s **`runTabsPickerReduce`** (and related planners) are WASM-backed wrappers under **`lib/features/bmxt-core/tabs-picker/`** (see **Tab picker — implementation** under **`tab`**).

**UI host:** Enter in the BMXt window calls WASM first (`useCommandDispatch` → `applyUiAction`). Context-only gates remain: external settings recovery and session name typing. Compound / pipe **planning** is WASM; the **execution loop** stays in TypeScript (`command-line/`). Effect-producing lines still use **`RUN_CMD`** → Service Worker → **`SessionPatch[]`**. Picker layout, focus, **`Esc` → prompt**, and **`-exit -list`** are under **[Picker UI (side columns)](commands/picker-and-tabs.md#picker-ui)**; sessions under **[`session`](commands/session.md#session)**; settings under **[`setting`](commands/setting.md#setting)**; nav under **[Nav mode](commands/nav.md#nav-mode)**; translation under **[`translate`](commands/translate.md#translate)**.

<a id="inter-command-vocabulary"></a>

### Inter-command vocabulary (closed IR)

Commands must not wire to each other by name. They communicate only through a **closed vocabulary**:

| Channel | Schema / type | Role |
|---------|----------------|------|
| **DispatchBundle** | `lines` \| `effects` \| `ui` \| `msgs` | Rust → host plan after `run` / `classify` |
| **ListResult** | `bmxt-list/1` | Plain `-list` / picker projection |
| **BmxtRuleStream** | `bmxt-rule/1` | Pipe `|` stage handoff (from ListResult via adapter) |
| **Exit status** | `0` / `1` / `2` / `127` | Compound `&&` / `||` / `;` sequencing |

**Index (code):** `lib/features/command-line/inter-command/` — `LIST_KIND_TO_BMXT_RULE_KIND`, `preferredCommandAddPath()`, channel constants.

**Rule:** Prefer **reusing** an existing Effect, UiAction, ListRecordKind, or pipe `acceptsKinds`. **Extend** a catalog only when reuse is impossible (see **[Command add procedure](#command-add-procedure)** and **`manifest/templates/`**).

<a id="list-commands-registry"></a>

### `-list` output registry

All **plain** `-list` subcommands share one pipeline (POSIX-style: one schema, one formatter, pluggable producers):

```
token line → matcher (registry) → ListResult (bmxt-list/1) → plain lines (+ summary footer)
                                      ↓
                               bmxtRule stream (bmxt-rule/1) → pipe consumer (e.g. close)
```

| Module | Role |
|--------|------|
| **`lib/features/bmxt-rule/`** | **bmxtRule** inter-command stream (`BmxtRuleStream`, validate, NDJSON serialize, `from-list-result` adapter) |
| **`manifest/bmxt-rule.json`** | Kind catalog and field hints (extensible; single source for the stream spec) |
| **`lib/features/bmxt-candidate/`** | **bmxtCandidate** prompt menu spec (catalog loader, validate, runtime provider registry) |
| **`manifest/bmxt-candidate.json`** | Candidate menu profile, compound/pipe segment contexts, per-command zones, data sources |
| **`lib/features/command-line/list-output/`** | `ListResult` / `ListRecord` types, `formatListPlainLines`, legacy TSV (`format-pipe.ts`), summary line |
| **`lib/features/command-line/list-commands/`** | Matcher table (`LIST_COMMAND_MATCHERS`), `matchPlainListCommand`, `tryRunPlainListCommand`, `runPlainListForCommandId`; heavy plugins loaded via **dynamic import** |
| **`lib/features/<feature>/*-list-command.ts`** | Per-command plugin: parse match, `fetchListResult`, `formatPlainLines` |
| **`lib/features/<feature>/*-list-result.ts`** | Domain data → `ListRecord[]` |
| **`lib/features/dispatch/handlers/effects/*-list.ts`** | Service Worker: thin `runPlainListForCommandId` wrapper |

**Who runs plain `-list`:**

| Command | Plain path | `<list> | picker` path |
|---------|------------|-----------------|
| `tab -list` | `RUN_CMD` → `tabs_list` | UI (`handle-tabs-list.ts`) |
| `dom -list` | `RUN_CMD` → `dom_list` | UI (`handle-dom.ts` → picker column + `dom-list` job) |
| `search -list` | `RUN_CMD` → `search_list` | UI (`handle-search.ts` → `search-list` job) |
| `session -list` | UI → `tryRunPlainListCommand` | UI inline picker |
| `setting -list` | UI → `tryRunPlainListCommand` | UI settings picker column |

**Pipes:** `lib/features/command-line/pipe/run-pipe-chain.ts` fetches **`ListResult`**, converts it to **`bmxtRule`** (`bmxtRuleStreamFromListResult`), and passes **`BmxtRuleStream`** between segments. Consumers are registered in **`pipe/consumers/registry.ts`** (**`picker`**, **`open`**, **`jump`**, **`move`**, **`new-window`**, **`back`**, **`forward`**, **`reload`**, **`close`**, **`tab -send`**, **`bookmark -remove`**, **`bookmark -move`**, **`bookmark -send`**, **`history -delete`**; kind-compatibility checks — navigation/close/`move`/`new-window` act on **`page.open`**; **`picker`** also needs the producer **`ListResult`**; **`open`**/`**jump`**/tab bulk cover CUI parity).

<a id="bmxt-rule"></a>

### bmxtRule (inter-command stream)

**bmxtRule** is BMXt’s structured stream for **pipe** and future inter-command handoff. Schema id: **`bmxt-rule/1`**. Catalog: **`manifest/bmxt-rule.json`**.

Each record uses an **extensible entry array** — attributes are `[key, value]` pairs so kinds can gain or drop fields without breaking older consumers:

```json
{
  "schema": "bmxt-rule/1",
  "producer": [["command", "tab"], ["subcommand", "-list"]],
  "records": [
    {
      "kind": "page.open",
      "entries": [
        ["url", "https://example.com"],
        ["pageTitle", "Example"],
        ["tabId", 42],
        ["windowId", 1],
        ["active", true]
      ]
    }
  ]
}
```

Resource identity is factual **absolute path**, then **channel** (`page` / `history` / `bookmark` / `snapshot`), then **instance key** (`tabId`, `lastVisitTime`, `bookmarkId` + name/date, snapshot `store`+`path`). The same URL can appear once per channel. **`url`** is a reference for URL actions (`open`, send); it is not snapshot identity. A snapshot absolute path is `snapshot://store/path`.

| Kind | Domain | Typical keys |
|------|--------|----------------|
| **`page.open`** | Open http(s) tab (channel `page`) | `url`, `pageTitle`, `tabId`, `absolutePath`, `channel`, … |
| **`page.window`** / **`page.group`** | Tab tree containers | `windowId`, `focused`, `label`, … |
| **`bookmark`** | Bookmark (channel `bookmark`) | `url`, `pageTitle`, `bookmarkId`, `parentId`, `dateAdded`, `absolutePath`, `channel`, … |
| **`bookmark.folder`** | Bookmark folder | `pageTitle`, `bookmarkId`, `parentId`, … |
| **`history`** | History visit (channel `history`) | `url`, `pageTitle`, `lastVisitTime`, `visitCount`, `absolutePath`, `channel`, … |
| **`markdown.file`** | Saved snapshot (channel `snapshot`) | `absolutePath`, `pageTitle`, `path`, `store`, `fileName`; `url` is the origin page reference |
| **`search.hit`** | Search hit (remaps by exact channel) | `url`, `pageTitle`, `source`, `channel`, `absolutePath`, … |
| **`dom.node`** / **`dom.notice`** | DOM list rows | tag/path/notice fields, … |
| **`session.row`** | Terminal session | session id / display name, … |
| **`setting.field`** | UI settings row | field id / value, … |

Canonical catalog: **`manifest/bmxt-rule.json`** (and **`LIST_KIND_TO_BMXT_RULE_KIND`** in **`inter-command/vocabulary.ts`**).

**Runtime:** pipe stages pass **`BmxtRuleStream` in memory** (same shape as JSON). NDJSON projection is for fixtures, export, and tests (`lib/features/bmxt-rule/fixtures/`). **Plain `-list`** still prints human-oriented lines (**`bmxt-list/1`**); only **multi-stage `|`** uses bmxtRule between commands. Legacy **`ListResult`** remains for picker and plain formatters; adapters live in **`lib/features/bmxt-rule/adapters/from-list-result.ts`** and per-feature helpers (e.g. **`tabs-bmxt-rule.ts`**).

**Adding a new `-list` producer** — see the checklist under **[Command add procedure](#command-add-procedure)**.

<a id="bmxt-candidate"></a>

### bmxtCandidate (prompt candidate menu)

**bmxtCandidate** is BMXt’s specification for the **inline floating candidate menu** on the prompt (Tab / continuation / real-time filtering). Schema id: **`bmxt-candidate/1`**. Catalog: **`manifest/bmxt-candidate.json`**.

| Layer | Role |
|-------|------|
| **Profile** | Tier names (`first` / `second` / `third` / `rest`), filter modes (`prefix` while closed, `contains` while open), open/close triggers, selection keys |
| **Segment contexts** | When **`&&`**, **`||`**, **`;`**, or **`|`** starts a fresh token span, which candidate set to show |
| **Command zones** | Per-command tier bindings (manifest static tokens + runtime providers) |
| **Data sources** | Browser/UI facts commands may read for dynamic candidates |

**Compound & pipe:** After a **list operator** (`&&`, `||`, `;`), the **active compound segment** resets to **first-tier** commands (same as a new line). After **`|`** inside a segment, **pipe stage 0** follows normal command zones (e.g. `tab -list`); **pipe stage 1+** shows **`registry.pipeConsumers`** (`picker` / `back` / `forward` / `reload` / `close` / `c` / `tab`). Tab on an empty tail after an operator opens the menu (`scanCompoundSegmentSpans` + `resolveActiveCommandSegment`).

**Runtime data sources** (commands declare which they use in `commands[].zones`):

| Source id | Domain | Typical use |
|-----------|--------|-------------|
| **`browser.openTabUrls`** | Open http(s) tabs | `tab -moveurl`, `search -list` pattern, `dom -list` pattern |
| **`browser.openTabTitles`** | Tab titles | Labels for tab ids; search pattern hints |
| **`browser.tabIds`** | Tab tree ids | `group new`, `snapshot -save` |
| **`browser.windowLabels`** | Window rows | `snapshot -save` picker labels |
| **`browser.tabGroupLabels`** | Group rows | `snapshot -save` picker labels |
| **`browser.historyUrls`** / **`browser.historyTitles`** | History | URL/title completion on rest tails |
| **`ui.commandHistory`** | Prompt history | `search -list` pattern, `session -new` name hints |
| **`ui.sessionNames`** | Session display names | `session -switch`, `-new`, `-setting-name` |

**Merge rule:** For the cursor tier, matching **`commands[].zones`** are filtered by `when`, each **`sources[]`** entry contributes values, duplicates are removed in order, then the profile **filter** is applied on every keystroke while the menu is open.

**Runtime:** Fixed tokens (tiers 1–3) come from WASM **`complete`**. **`resolveImeTokenPicker`** applies host filter UX and live overlays (`dom -list` remaining options, page-active modes). **`manifest/bmxt-candidate.json`** + **`lib/features/bmxt-candidate/`** are a **design/validate catalog** and optional live-provider stubs — **not** the fixed-token runtime engine. **`BMXT_CANDIDATE_PROVIDERS`** may later supply Chrome/UI dynamic candidates only.

**Adding fixed-token candidates for a command** — extend **`manifest/bmxt-codegen.json`** `subcommands` (codegen → WASM registry + `command-subcommands.gen.ts` fallback). For catalog documentation of zones/dataSources, update **`manifest/bmxt-candidate.json`** in sync.

**Main directories:**

- **`manifest/bmxt-codegen.json`** — single source for command registry + **`commands[].subcommands`** (second/third fixed tokens, tail kinds) + Effect schema + TS handler wiring (see **`pnpm run codegen`**)
- **`manifest/bmxt-sync-wire.json`** — Family wire schema for [BMXT-WIRE/2](spec/bmxt-wire.md) (codegen)
- **`manifest/bmxt-snapshot.json`** — snapshot format and limits for [BMXT-SNAPSHOT/1](spec/bmxt-snapshot.md) (codegen)
- **`crates/bmxt-core/`** — Rust `cmd/*.rs` + plans; **`lib/features/bmxt-core/`** — TS WASM host, registry metadata, tabs-picker wrappers
- **`lib/features/bmxt-window/`** — main BMXt window UI (log, prompt, IME, picker launch)
- **`lib/features/cli-setup/`** — `bmxt setup` on the extension side: claim protocol (ECDH P-256 / SAS), setup port in the SW, setup session, one-time settings receiver, pre-setup backup for `setting -restore-setup`
- **`lib/features/side-picker/`** — shared side-column picker UI (panel host, `PickerListShell`, `usePlainPickerKeyboard`, interaction kernel, wrappers)
- **`lib/features/extension-storage/`** — `chrome.storage.local` keys and log/history caps
- **`lib/features/page-dom/`** — injected DOM helpers and formatters (`dom -list`)
- **`lib/features/snapshot/`** — Markdown snapshots (`snapshot -save`, `-watch`, `-scan`, `-read`, capture rules, `--open-url` / `--open-file`), IndexedDB store (`snapshot-db.ts`) with vault/bundled/CLI-bridge mirrors, **`search -list --snapshot`**. `--open-file` on the extension is executed by the same-PC CLI
- **`lib/features/file-transfer/`** — chunked file transfer with the CLI (`file_transfer`): queue, progress, cancellation, and failure reasons. The state machine is Rust `crates/bmxt-core/src/file_transfer.rs`; the CLI side is `hosts/cli/src/file_transfer.rs`
- **`lib/features/bmxt-rule/`** — **bmxtRule** stream (`bmxt-rule/1`, validate, serialize, adapters)
- **`manifest/bmxt-rule.json`** — bmxtRule kind catalog (extensible entry arrays)
- **`lib/features/bmxt-candidate/`** — **bmxtCandidate** prompt menu spec (catalog loader, validate, provider registry)
- **`manifest/bmxt-candidate.json`** — candidate menu profile, segment contexts, command zones, data sources
- **`lib/features/command-line/list-output/`** — canonical **`-list`** plain output (`ListResult`, `bmxt-list/1`)
- **`lib/features/command-line/inter-command/`** — closed vocabulary index (`LIST_KIND_TO_BMXT_RULE_KIND`, add-path helper)
- **`manifest/templates/`** — new-command checklist and reuse / list / pipe templates
- **`lib/features/command-line/list-commands/`** — **`-list` producer registry** and unified plain runner (`tryRunPlainListCommand`)
- **`lib/features/command-line/commands/`** — **`CommandEntry`** registry (`runCommand`), null-sink redirects, plain-list composition
- **`lib/features/command-line/command-output.ts`** — stdout/stderr channels and session-log encoding (Rust mirror: **`bmxt_core::CommandOutput`**)
- **`hosts/cli/src/command_io.rs`** — CLI aggregated sink + **`InteractionMode`** (Interactive REPL / NonInteractive `exec`)
- **`hosts/cli/src/shell.rs`** / **`picker/`** / **`dom_nav_host.rs`** — CLI REPL candidate overlay · ratatui pickers · peer `dom`/`nav` RPC (todo §17–§20)
- **`lib/features/sync/bus/apply-remote-dom-list.ts`** / **`apply-remote-nav-control.ts`** / **`apply-remote-probe-capabilities.ts`** / **`apply-remote-snapshot.ts`** — peer handlers for remote `dom` / `nav` / probe / `snapshot`
- **`lib/features/command-line/pipe/`** — **`|`** pipe chains (`run-pipe-chain.ts`, **`pipe/consumers/`** registry · closed vocabulary)
- **`lib/features/command-line/compound/`** — list operators **`&&` / `||` / `;`**, exit status (`EXIT_*`), sequential execution
- **`lib/features/nav/`** — nav overlay (`nav -enter` / Alt toggle); see **[Nav mode](commands/nav.md#nav-mode)**
- **`lib/features/translate/`** — translation assist (`translate -on` / `-off` / `-setting`, nav typing commit); see **[`translate`](commands/translate.md#translate)**
- **`lib/features/setting/`** — UI locale and appearance (`setting -list`, export/import zip, external bundle, CLI bridge (`settings-bridge-storage.ts`, `storage-bridge-client.ts`, `cli-relay.ts`), `log-level.ts`, `bmxt_ui_settings_v1`, `bmxt_ui_settings_storage_v1`); see **[`setting`](commands/setting.md#setting)**
- **`lib/features/security/`** — BMXt-gate host, password vault, approval holds and standing allows, read grants, audit log, and `[sync]` activity
- **`lib/features/prompt-link/`** — relays background work to the prompt window, which owns the Family / CLI connections
- **`lib/features/prompt-log/`** — in-memory log archive and `setting -log-export`
- **`lib/features/session/`** — terminal sessions (`session -list` / `-switch` inline pickers, session bar); see **[`session`](commands/session.md#session)**
- **`lib/features/job/`** — per-scope **`JobRunner`**, cancel handles, optional in-memory audit log; see **[Job execution](#job-execution)**
- **`entrypoints/bmxt-nav-overlay.content/`** — WXT content script on https pages for nav overlay, snapshot watch, and the snapshot rule picker
- **`entrypoints/bmxt-setup.content/`** — static content script for the door's `/setup` page (`bmxt setup` claim; feature code in `lib/features/cli-setup/`)
- **`lib/features/dispatch/`** — **`effect-types.ts`** / **`apply-dispatch.gen.ts`** (generated) + hand-written **`handlers/effects/*`**
- **`lib/features/builtin-commands/`** — generated Tab / IME helpers (`completion-fallback.ts`, `command-subcommands.gen.ts`); Enter continuation SoT is Rust `promptPrefix`
- **`entrypoints/background/index.ts`** — `RUN_CMD` wrapped in a **`run-cmd`** job (`persist: false`); `runDispatch` → lines / `applyHostEffects` → **`SessionPatch[]`** returned to the UI (`exit` → `exit_pane` patches; last session → `closeWindow` + legacy storage cleanup)

<a id="job-execution"></a>

### Job execution (background work)


Long-running or cancelable work runs through **`lib/features/job/`** — a **`JobRunner` per scope id** (each terminal session id in the BMXt UI, plus reserved scopes **`__background__`** for Service Worker dispatch and **`__terminal__`** for global tab-picker refresh).

| Job kind | Typical scope | Supersede policy | Where started |
|----------|---------------|------------------|---------------|
| `search-list` | session id | cancel-previous | `bmxt-shell.tsx` (`search -list … | picker`) |
| `dom-list` | session id | cancel-previous | `bmxt-shell.tsx` (`dom -list … | picker`) |
| `run-cmd` | `__background__` | parallel | `entrypoints/background/index.ts` (most `RUN_CMD` lines) |
| `tab-picker-refresh` | `__terminal__` | coalesce-latest | tab-picker follow-tab refresh |

**Cancel:** **`Ctrl+C`** on the prompt, **`* -exit -list`** while a picker job is loading, or starting a new job of the same kind in the same scope (for **cancel-previous** kinds). **`Ctrl+C`** on a busy prompt also cancels that command's file transfers (`command-busy/busy-transfer.ts`).

**Optional audit log:** In the BMXt UI tab only, completed job records may be kept in an in-memory trail (`job-audit-memory`, pruned per scope). The Service Worker never loads this module — background **`run-cmd`** jobs use **`persist: false`**.

**Search loading progress:** Progress lines for **`search -list`** are batched with **`requestAnimationFrame`** in the active shell (`use-batched-search-loading-progress.ts`) so heavy scans do not force every session pane to re-render; merged into the search picker when results arrive.

**Implementation:** **`job-types.ts`**, **`job-runner.ts`**, **`job-handle.ts`**, **`use-session-job-runner.ts`**, **`dispatch-context-from-job.ts`**, optional audit under **`lib/features/job/db/job-audit-memory.ts`**.

<a id="add-new-built-in-command"></a>

### Add a New Built-in Command

Start with **[`shared/manifest/templates/new-command.checklist.md`](../shared/manifest/templates/new-command.checklist.md)** (vocabulary-first). Template index: **[`shared/manifest/templates/README.md`](../shared/manifest/templates/README.md)**. For the full checklist (scaffold, reuse vs extend, verification), see **[Command add procedure](#command-add-procedure)** below.


1. Prefer **reusing** existing Effect / UiAction / list kinds (`manifest/templates/`).
2. Edit **`manifest/bmxt-codegen.json`** and/or run **`pnpm run new:command -- <module> <name> [aliases...]`**.
3. Implement **`run`** in **`crates/bmxt-core/src/cmd/<module>.rs`**. Extend TS executors **only** when the closed vocabulary cannot express the command.
4. Run **`pnpm run codegen`**, **`pnpm run build:wasm`**, then **`verify:manifest`** / **`check:generated`**.

<a id="command-add-procedure"></a>

### Command add procedure


- **Vocabulary first:** Follow **[Inter-command vocabulary](#inter-command-vocabulary)**. Start from **[`shared/manifest/templates/new-command.checklist.md`](../shared/manifest/templates/new-command.checklist.md)** (decision tree + checklists; index **[`shared/manifest/templates/README.md`](../shared/manifest/templates/README.md)**). Examples: **`command-reuse-effects.example.rs`**, **`command-reuse-ui-action.example.rs`**, **`command-list-producer.steps.md`**, **`pipe-consumer.steps.md`**.
- **Command-line token model:** When adding or changing commands, follow **[Command-line token model (first / second commands)](commands.md#command-line-token-model)** and **`.cursorrules`** (first → second ordering, **no** short aliases for first/second tokens). When a second token is required, **Enter** on the lone first token must return Rust **`msgs` + `promptPrefix`** (`require_second_token` / `msgs_with_prompt`) — do **not** add TS Enter continuation. Second-token **Tab** lists come from generated **`command-subcommands.gen.ts`** (manifest **`subcommands`**). See **[Prompt semantics (Rust SoT)](#prompt-semantics-sot)**.

- **Single source of truth:** **`manifest/bmxt-codegen.json`**. Do **not** edit generated files by hand: **`registry/table.gen.ts`**, **`effect-types.ts`**, **`ui-action-types.ts`**, **`apply-dispatch.gen.ts`**, completion helpers, **`crates/bmxt-core/src/generated/*.rs`**. Regenerate with **`pnpm run codegen`**.
- **Recommended:** `pnpm run new:command -- <module> <canonical_name> [aliases...]` — scaffolds **`crates/bmxt-core/src/cmd/<module>.rs`**, updates **`commands[]`**, runs **codegen**. Then implement **`run`** using a template under **`manifest/templates/`**.
- **Manual path:** Add **`commands[]`** row + **`crates/bmxt-core/src/cmd/<module>.rs`** + wire **`cmd/mod.rs`**, then **`pnpm run codegen`** and **`pnpm run build:wasm`**.
- **Reuse path (prefer):** Return only existing **`HostEffect`** / **`UiAction`** / list kinds — **no new TS executor**. Update i18n + README + **`_context/map_command.csv`**.
- **Extend path (only if needed):**
  - **Effect:** `effects[]` → codegen → **`handlers/effects/<tsHandlerFile>.ts`**
  - **UiAction:** `uiActions[]` → codegen → **`crates/bmxt-core/src/generated/ui_action.rs`** / **`ui-action-types.ts`** + hand-written **`apply-ui-action.ts`** (`ir.rs` only re-exports generated `UiAction`; do **not** edit the enum there)
  - **List / pipe kinds:** `list-output/types.ts` + **`inter-command/vocabulary.ts`** + **`manifest/bmxt-rule.json`** + adapter / consumer registry
- **Checks:** **`verify:manifest`**, **`verify:host-blind`**, **`check:generated`**, **`check:cli-command-io`** (todo §15.4), **`check:security-host-blind`** (todo §38.I), **`check:sync-host-blind`**, **`check:dispatch-host-blind`**, **`check:wire-destructive`**, **`cargo test -p bmxt-core`**, **`build:wasm`**, **`tsc`**, **`pnpm test`**, **`pnpm run build`**.
- **BMXt POSIX Profile (todo §15):** Use **`EXIT_*`** only; route success → stdout / diagnostics → stderr; keep picker / ask Interactive-only; CLI results via **`CommandIo`**; pipes = closed consumers + **`bmxtRule`**. See the **BMXt POSIX Profile** paragraph under Built-in Commands and [`new-command.checklist.md`](../shared/manifest/templates/new-command.checklist.md).
- **Compound / pipe:** Planning is WASM; the host loop is **`command-line/`** (`runDispatch` per segment → UiAction apply or background `RUN_CMD`). Pipe handoff is **bmxtRule** only (not command-name coupling).

#### Manifest `commands[].subcommands` (second / third tokens)

Every command row **must** include **`subcommands`**: use **`[]`** when the command has no fixed second-token family (e.g. `clear`). Non-empty arrays declare **canonical second tokens** (`head`, normally starting with `-`; literal **`help`** is allowed for per-command manuals), optional **fixed third tokens** after that head (`trailingTokens`, e.g. `-u` after `tab -list`), and an optional **`tail`** hint for tooling: **`none`** | **`rest_http_url`** | **`rest`** (dispatch semantics live in **`crates/bmxt-core/src/cmd/<module>.rs`**; keep literals in sync—**`pnpm run verify:manifest`** checks each `head` appears in the Rust cmd file, except **`help`** which is handled in **`help_cmd.rs`**).

**`pnpm run codegen`** emits **`lib/features/builtin-commands/command-subcommands.gen.ts`** (Tab completion + IME/eligibility helpers such as **`continuationPromptAfterLoneFirstToken`** / **`isSecondToken`**). **Enter** continuation itself is owned by Rust (`promptPrefix`). Copy from **`manifest/templates/command-with-subcommands.example.json`** when adding a new first+second family.

##### How to add second/third tokens (checklist)

1. Edit **`manifest/bmxt-codegen.json`**: set **`subcommands`** to **`[]`** or a list of **`{ head, trailingTokens?, tail? }`** (see **`manifest/templates/command-with-subcommands.example.json`**).
2. Run **`pnpm run codegen`** (regenerates **`command-subcommands.gen.ts`** and **`table.gen.ts`**).
3. In **`crates/bmxt-core/src/cmd/<module>.rs`**, implement **`run`** and reference **each `head` as the same string literal** as in the manifest (required for **`pnpm run verify:manifest`**).
4. If the prompt should Tab-complete **third** fixed tokens after a head, use generated **`listThirdTokenCandidates`** (and add a completion zone in the shell if needed).
5. Run **`pnpm run verify:manifest`**, **`pnpm run check:generated`**, **`pnpm exec tsc --noEmit`**, then **`pnpm run build`** as needed.

**Hand-written browser logic (`handlers/effects/*.ts`) vs codegen:** Those files are **not** regenerated. After you change **`effects[]`** in the manifest and run codegen, **keep the corresponding handler** (`tsHandlerFile` / `tsHandlerExport`) aligned with the generated **`HostEffect`** types and **`apply-dispatch.gen.ts`** imports. For **`-list`** effects, call **`runPlainListForCommandId`** from **`lib/features/command-line/list-commands/`** instead of duplicating format logic.

#### Adding a plain `-list` producer (registry plugin)

Follow **`manifest/templates/command-list-producer.steps.md`**. Summary:

1. In **`lib/features/<feature>/`**, add **`*-list-result.ts`** (domain → `ListResult`) and **`*-list-command.ts`** (`ListCommandEntry`: `fetchListResult` + `formatPlainLines`). Reuse **`formatListPlainLines`** / **`appendListPlainSummary`** from **`list-output/`**. Prefer **existing** `ListRecordKind` values.
2. In **`lib/features/command-line/list-commands/registry.ts`**, append a **matcher** row to **`LIST_COMMAND_MATCHERS`** and a **`loadListCommandEntry`** case.
3. If the command needs Chrome APIs from the Service Worker, add manifest **`effects[]`** entry → **codegen** → **`handlers/effects/*.ts`** calling **`runPlainListForCommandId`**. If data lives only in the UI (like **`session`** / **`setting`**), use **`runtime: "ui"`** and **`tryRunPlainListCommand`**.
4. New kinds: extend **`ListRecordKind`**, **`inter-command/vocabulary.ts`**, **`manifest/bmxt-rule.json`**, and **`from-list-result.ts`**.
5. Update **`manifest/bmxt-codegen.json`**, **`crates/bmxt-core/src/cmd/<module>.rs`**, **`<list> | picker`** routing if needed, i18n, this README, and **`_context/map_command.csv`**.

**Architecture reminder:** Prompt-facing meaning (usage keys, `promptPrefix`, incomplete `-setting` plans) is **Rust/WASM**; TypeScript is the paint host + host Effect executor (Chrome / Firefox adapters). See **[Prompt semantics (Rust SoT)](#prompt-semantics-sot)**.

