# changeReport (implementation overview)

> Japanese: **[docs/ja/change-report.md](ja/change-report.md)**.
>
> The canonical release bullet lists live in the **[Changelog](changelog.md)**. This page surveys the same history from **three angles**, with plain-language technical notes.

## How to read this page

| View | Section | Best for |
|------|---------|----------|
| **A** Versions | [A. By version](#a-by-version) | What landed in a given release |
| **B** Eras | [B. Era milestones](#b-era-milestones) | Multi-month arcs |
| **C** Themes | [C. Cross-cutting themes](#c-cross-cutting-themes) | How one capability evolved across versions |

**Product versions:** Extension (`package.json`) and CLI (`hosts/cli`, tags `cli-v*`) semvers are **independent**. Runtime compatibility is `wireProtocol` + `features` (`sync -status`), not matching product numbers. Current pairing: CLI **0.4.8** ↔ extension **0.97.3**.

---

## B. Era milestones

Reconstructed from local git (repo start 2026-04-29, ~880 commits), the changelog, and tags.

### B1. Late Apr–early May 2026 — Bootstrap and command-core experiments

Scaffolded the prompt / tabs shell and first tried moving command execution into **Rust / WASM**. That experiment was later removed, then reintroduced as the long-term core—this era is the start of that loop.

- Landmarks: initial commit, PR #6 `test_rustWasm`

### B2. May 2026 — Keyboard-first surface (~0.4.x)

Added **nav** (virtual cursor on the page) and **dom** (element inventory), with list work in a side-panel **picker**. IME-aware input, install/update welcome, and translate landed in the same band.

- Versions: **0.3.5–0.4.6**

### B3. Late May–mid Jun 2026 — Settings, search, toolchain (0.5–0.6.9)

Hardened **setting**, cross-cutting **search**, and EN/JA i18n while migrating **Plasmo/npm → WXT/pnpm**. Welcome content moved out of the package; heavy **SQLite-on-WASM** caching was dropped.

- Versions: **0.5.3–0.6.9**, tag `version-Up` (2026-06-13)

### B4. Late Jun–Jul 2026 — Float, pipes, core split (0.7.5–0.8.0)

**snapshot** (Markdown save), dom `--with`, `&&` compounds, in-tab **float prompt**. Command meaning moved back into **Rust → WASM (`bmxt-core`)**; TypeScript stayed on UI and browser API effects. `tabs` → `tab`, plus browse / pipes.

- Versions: **0.7.5–0.8.0**, tag **`0.8.0`** (2026-07-25)

### B5. Sep–Oct 2026 — Mobile, permissions, Firefox (0.8.2–0.8.5)

**Mobile host-ui** for Android/Vivaldi (retired in 0.97.1), Japanese caret fixes, **host_permissions** injection without reload on open https tabs, https-only in-page ops and stricter message senders. **Firefox** host and WebDriver e2e matured.

- Versions: **0.8.2–0.8.5**, tag **`0.8.2`** (2026-09-12), PRs #97 / #101

### B6. Early–mid Nov 2026 — Family / WebRTC (0.9.0+)

**WebRTC Family (sync)** for cross-process / cross-profile handoff. Candidate help text and tutorial improved learnability in parallel.

- Versions: **0.8.7–0.9.5**

### B7. Late Nov 2026 — BMXtCLI, daemon, MCP (cli-v0.1–0.3.3)

Shipped terminal **BMXtCLI**, later split the connection host into a **daemon**, and exposed **MCP stdio** (`bmxt mcp`) with typed tools / `bmxt_run`. Extension side: bookmark/history pickers, system check, typing effects.

- Tags: **`cli-v0.1.0`–`cli-v0.3.3`**, extension around **0.96.1**

### B8. Dec 2026 — Normalization, mesh, visual loop, setup wizard (0.96.3–0.96.6)

Aligned command semantics on the **core source of truth**, multi-peer close, delayed / infinite-scroll dom, extension↔CLI version checks, connection banner UI. **`tab -shot`** returns a DOM schematic plus paths for MCP “see → act → re-check”. The **`bmxt setup`** wizard then made first-time setup a single pass from the terminal to a linked browser (time-limited `/setup` page, 6-digit code, settings push over WebRTC), and Family envelopes became v2 only.

- Versions: extension **0.96.3–0.96.6**, CLI **0.3.4–0.4.0**

### B9. Mid–late Dec 2026 — Wire spec, password and approval, desktop focus (0.97.1)

Messages on the Family DataChannel were standardized as **BMXT-WIRE** (first version 1, then version 2 with every length counted in UTF-8 bytes), with TS and Rust types / validators generated from one manifest (`bmxt-sync-wire.json`). Its first consumer is **remote nav**: drive a peer's tab (for example Firefox) from Chrome, translating on the Chrome side and sending only the committed text. On top of that, the Family key moved into a **password vault**, every change requested by another device, the CLI, or MCP is **held until a person approves it**, and the gatekeeper for those requests, **BMXt-gate**, decides and records each one in Rust. Fuzz testing, Kani proofs and TLA+ models landed, and phone / mobile support was dropped to focus on desktop. Tab pinning, `tab -pull`, quoted arguments and the `| browse` → `| picker` rename shipped in the same release. The work was first planned as 0.96.7 / CLI 0.4.1 and shipped together as 0.97.1 / CLI 0.4.6 (the CLI 0.4.5 release build failed, and extension 0.97.0 was not released because its AMO submission could not be redone under the same version).

- Versions: extension **0.97.1**, CLI **0.4.6**

### B10. Late Dec 2026 — Snapshot capture, CLI bridge, standing allow (0.97.2)

**snapshot** grew from a one-off save into a way to keep collecting page text: **`snapshot -watch`** merges repeated captures into one Markdown file, **`snapshot -scan`** scrolls through lazy pages, and **capture rules** limit capture to chosen elements. The format is fixed in **[BMXT-SNAPSHOT/1](spec/bmxt-snapshot.md)**, and the same commands run on another browser from the CLI or MCP. Settings and snapshots now always have their main copy inside the extension, and the new **CLI bridge** mirrors them to disk through the CLI, also in Firefox. One snapshot holds up to about 50 MB, and files move to the CLI in verified chunks with progress shown in the prompt. Search lists each source of a URL as its own row. For CLI / MCP work, a person can allow one CLI's changes until the prompt window closes, and activity from other devices is written to the prompt log.

- Versions: extension **0.97.2**, CLI **0.4.7**

### B11. Early Jan 2027 — Input confirmation and connection reliability (0.97.3)

A maintenance release. Confirming a command now uses the text already in the input field, so a slow machine no longer applies a stale line. `sync -status` waits until its results are in the log. Family connections wait longer for the information they need and fail clearly when that information is missing. The CLI also fills in same-PC connection information when a peer advertises a name that this environment cannot resolve. In-window support opens GitHub.

- Versions: extension **0.97.3**, CLI **0.4.8**

---

## C. Cross-cutting themes

Index the same themes across versions. Bullets: [Changelog](changelog.md). Timeline context: [B](#b-era-milestones).

### C1. Command interpretation core (TypeScript ↔ Rust/WASM)

Turns prompt text into commands / effects. Early Rust trial (B1), removed at 0.3.5 for size, restored around 0.8.0 as **bmxt-core (WASM)**. December “command-as-source-of-truth” work keeps extension and CLI on one semantics. In 0.97.1, quote / escape parsing of arguments and substring candidate matching also moved into core, so both behave the same, and the remaining security, password, and sync-dialogue decisions moved from TypeScript into Rust crates (`bmxt-gate`, `bmxt-vault`, `bmxt-sync`).

### C2. Pickers and browse / pipes

Side-by-side list columns for tabs, DOM, search hits, etc. UX refreshed several times (0.5.x / 0.6.9); at 0.8.0 the picker command became **browse** and piping strengthened. Later reused for bookmark / history (0.96.1). In 0.97.1 `| browse` was renamed **`| picker`**, and the approval column became the first picker with its own small prompt.

### C3. In-page ops (nav / dom / search --page / snapshot)

**nav** = virtual cursor; **dom** = inventory; **snapshot** = Markdown save; **search --page** = in-page find. From 0.8.5 mostly **https**, with **host_permissions** aiming at no-reload inject. Delayed/infinite-scroll dom and **tab -shot** extend this for LLM control. **Remote nav** (`nav -enter --device … --tab …`, 0.97.1) points the nav HUD at a Family peer's tab. 0.97.2 added snapshot watch, scan, and capture rules, remote snapshot commands, `nav -scroll`, and DOM paths in `dom -list`.

### C4. Settings, i18n, welcome / release notes

**setting** for appearance and export targets; bilingual UI. Welcome hosted outside the package (0.6.9). Roles split across `release-notes.json`, `welcome-content.json`, and changelog (see changelog “sources of truth”). Since 0.97.2 the internal copy is always canonical, and an external folder or the CLI bridge is a mirror that `setting -reload` reads back.

### C5. Build, verify, multi-browser

**WXT** + **pnpm** (0.6.9). Chrome plus **Firefox** / AMO kit and WebDriver e2e (B5). Permission and message boundaries (e.g. RUN_CMD only from extension UI) are store/security pillars.

### C6. Family / WebRTC / sync

Join browsers and CLI in one Family for tab send and peer ops. Auto-reconnect, sync ON/OFF, mesh recovery, and the connection banner invest in staying connected (0.9.0–0.96.3). 0.97.1 turned the traffic itself into a spec, **[BMXT-WIRE/2](spec/bmxt-wire.md)**: strict frame validation, sender checks, idempotency keys, disconnect rules, runtime `capabilities`, and lengths in UTF-8 bytes are now shared rules for every host. 0.97.2 added new features without changing `wireProtocol` and made the prompt window the only owner of connections.

### C7. BMXtCLI, daemon, MCP

Terminal peer with the same command vocabulary. Long-lived connectivity via **daemon**; agents via **MCP** (typed tools + `bmxt_run`). `tab_shot` for visual feedback. **`bmxt setup`** (0.4.0) walks first-time users through Family, browser link, and settings push. Pairing recorded in CLI notes `extension` from 0.3.5. 0.4.7 lets the CLI keep the bridge mirror of settings and snapshots and run snapshot commands on a connected browser.

### C8. Mobile / touch UI (retired)

**Mobile host-ui** (0.8.2): tap to accept candidates, tap-outside to dismiss, with the input modality forked via setting. 0.97.1 ended phone / mobile browser support and removed the `host-ui` setting and mobile UI; BMXt is desktop-only. Leftover `hostUiMode` / `extraKeysMode` values are ignored on import.

### C9. Security: password, approval, BMXt-gate

Until 0.96.6 the Family key was kept as plain text and peers could change a browser directly. 0.97.1 encrypts the key with a password (Argon2id → AES-256-GCM; earlier data is discarded, not migrated), holds every change from another device, the CLI, or MCP until a person approves it in the receiving browser (typing `approve` and a confirmation code in the approval picker), refuses page reads from other devices by default (`sync -allow`), and records each decision in an audit log (`sync -audit`). One Rust gatekeeper, **BMXt-gate**, makes these decisions; CI checks fail when TypeScript tries to decide them again. In 0.97.2 a person approving a CLI / MCP change may allow that CLI's non-destructive changes until the prompt window closes; closing and deleting are still approved one at a time. Requests and decisions also appear in the prompt log.

---

## A. By version

Headings match the changelog. Each entry pairs a short summary with a plain technical note.

### Extension

#### 0.97.3

- **Summary:** Command confirmation uses the text already in the input field; `sync -status` waits for its log lines; Family connections wait longer for needed information and report a failure when it is missing; in-window support opens GitHub.
- **Note:** A reliability release. Typing and Enter stay aligned on a slow machine, and same-PC pairing is more likely to succeed. `wireProtocol` stays 2.

#### 0.97.2

- **Summary:** Internal storage canonical for settings and snapshots, with `setting -reload` for disk mirrors; CLI bridge storage; `snapshot -watch`, `-scan`, `-read`, `--open-url`, `--open-file`; capture rules; snapshot commands on other browsers; BMXT-SNAPSHOT/1; snapshots up to about 50 MB; chunked CLI file transfer with progress and Ctrl+C cancel; search rows per source with location; optional standing allow for CLI / MCP; `[sync]` activity log, `log-level`, and `setting -log-export`; `nav -scroll`; `dom -list --paths`.
- **Note:** Page text can now be gathered over time and read by an agent through the same commands a person types. Keeping the main copy inside the extension means startup no longer depends on a folder, and the CLI bridge gives Firefox a disk copy too. `wireProtocol` stays 2.

#### 0.97.1

- **Summary:** Password protection (`password`; earlier Family data discarded, every device re-joins); every change from another device needs a person's approval in the approval picker; page reads from other devices refused by default (`sync -allow` / `-deny`); BMXt-gate and `sync -audit`; `sync -setup` / `-connect` as prompt dialogues; `tab -pull`; `tab -pin-on` / `-pin-off`; remote nav and `sync -remote-nav`; `| browse` → `| picker`; substring candidates; quoted arguments; BMXT-WIRE/2 (UTF-8 byte lengths); control-character URLs refused; `nav help`; end of phone / mobile support; Firefox `translate -on` guidance and shortcut fix.
- **Note:** The biggest safety change so far: nothing another device asks for runs without a person in front of the receiving browser, and the key that joins devices is protected by a password. Device-to-device traffic is pinned down with a spec, generated code, and conformance tests, with remote nav as its first feature (text translated in Chrome can be typed into a page in Firefox). `wireProtocol` is now 2; update the extension and the CLI together. Planned as 0.96.7 and shipped as 0.97.1 (0.97.0 was not released).

#### 0.96.6

- **Summary:** Receives `bmxt setup` (setup page script, 6-digit code join, one-time settings push with `setting -restore-setup`); `setup` command in the prompt; envelope v2 only; Firefox door permission; window-focus fix after restart.
- **Note:** The browser half of the CLI setup wizard: a new browser can join the Family and take the CLI's settings without copy-pasting codes. Stronger envelopes mean the CLI and extension must be updated together.

#### 0.96.4

- **Summary:** `tab -shot` (DOM schematic JPEG + path list); works on Family peer tabs.
- **Note:** Capture command for agent loops that inspect operable controls, then click/type by path.

#### 0.96.3

- **Summary:** Local-hub auto-reconnect and sync ON/OFF; command normalization; multi-peer close; delayed/infinite-scroll dom; peer ops from the extension; version checks; mesh recovery; connection banner.
- **Note:** Batch focused on staying connected and sharing one command meaning between extension and CLI, with clear hub labeling in the UI.

#### 0.96.1

- **Summary:** search/setting/system check; bookmark & history pickers; typing effects; picker generalization.
- **Note:** Day-to-day surface: more lists use the same picker pattern, plus an environment health check and keystroke feedback.

#### 0.9.5 / 0.9.4 / 0.9.1

- **Summary:** UI and command-link polish; result icons; search display; sync group retention; startup links.
- **Note:** Stabilization after WebRTC landed—not a new domain so much as usability hardening.

#### 0.9.0

- **Summary:** tab picker filter fix; WebRTC cross-process linking.
- **Note:** Pivot from single-browser tool to **Family** across processes/profiles.

#### 0.8.7

- **Summary:** Command descriptions in candidates; tutorial.
- **Note:** Learnability after the command vocabulary grew.

#### 0.8.5

- **Summary:** host_permissions; https-only in-page ops; RUN_CMD/NAV_CONTROL sender lock-down; test hardening.
- **Note:** Security vs. practicality: inject into open https tabs without reload; reject commands from untrusted senders.

#### 0.8.4 / 0.8.3

- **Summary:** search picker improvements; Japanese caret disappearing-text bug.
- **Note:** Includes UTF-16 (JS) vs UTF-8 (WASM) cursor-index mismatches typical of international text.

#### 0.8.2

- **Summary:** Smartphone-oriented UI.
- **Note:** Touch host-ui; same commands, different input modality. Retired in 0.97.1.

#### 0.8.0

- **Summary:** Float prompt; command standardization; browse; Rust/WASM core; tab/nav split; TypeScript 6.
- **Note:** Skeleton of the current architecture—“semantics in WASM, UI and browser APIs in TS”—with clearer command names.

#### 0.7.5

- **Summary:** snapshot; dom `--with`; setting export targets; `&&`; tabs picker tweaks.
- **Note:** Keep pages as Markdown assets; pull links/elements from DOM into follow-on actions.

#### 0.6.9

- **Summary:** External welcome; WXT/pnpm; picker UX; drop sqlite/WASM.
- **Note:** Modernize the toolchain and cut package weight/perf costs that blocked iteration.

#### 0.6.0

- **Summary:** Normal popup window; search refresh + jobs; sqlite cache.
- **Note:** Treat UI as a dedicated extension page; job-ify heavy search (cache approach revised next).

#### 0.5.6 / 0.5.3

- **Summary:** i18n; session UI; setting; favicons; picker overhaul; search rewrite; shortcuts.
- **Note:** Appearance, language, sessions, and persisted settings start to feel product-complete.

#### 0.4.6 / 0.4.5 / 0.4.1 / 0.4.0

- **Summary:** Tab-group create fix; find→search; tree expand/collapse; translate; nav fixes; welcome open behavior.
- **Note:** Search rename/power-up plus practical translate/nav; tab trees become visible in the picker.

#### 0.3.8 / 0.3.5

- **Summary:** Welcome on update; keyboard focus; nav/dom/side-panel pickers; IME-like assist; temporary Rust removal.
- **Note:** Prototype of “drive the page from the keyboard.” Rust was dropped once for size (later restored as core).

### CLI (BMXtCLI)

Tags `cli-v*`. See GitHub Releases.

#### 0.4.8 (paired extension 0.97.3)

- **Note:** CLI counterpart to extension 0.97.3. Same-PC connections rewrite a peer's named information to this device's information, and connections wait longer for the information they need. Restart `bmxt daemon` after updating.

#### 0.4.7 (paired extension 0.97.2)

- **Note:** CLI counterpart to extension 0.97.2. Snapshot commands run on a connected browser with `--device` from the REPL, `bmxt exec`, and MCP. The CLI stores the bridge mirror (snapshots up to about 50 MB over chunked transfers), searches those snapshots, and opens them. Also `nav -scroll`, DOM paths in `dom -list` by default, and locations in search results.

#### 0.4.6 (paired extension 0.97.1)

- **Note:** CLI counterpart to extension 0.97.1 (0.4.1 was not released and the 0.4.5 release build failed; their changes are included). The Family key lives in a password vault and the password is asked on the terminal (login autostart stays locked); changes sent through MCP or `bmxt exec` wait for a person's approval in the browser, `--allow-mutations` is gone, and lines that change the CLI itself are refused from the door. Also `tab -pin-on` / `-pin-off` for tabs in a connected browser, substring REPL candidates, quoted arguments, `host-ui` removed, `| picker`, BMXT-WIRE/2, a nav lease for `nav -enter`, and a fuzz-found crash fix on a malformed Family expiry. Prebuilt binaries are now Linux x86_64 and Windows x86_64 only (no macOS). Update the extension together.

#### 0.4.0 (paired extension 0.96.6)

- **Note:** `bmxt setup` wizard (also `setup` in the REPL): language, Family, connection host, browser link by 6-digit code, optional settings push, autostart, Cursor MCP, answer file, and “Add a browser”. Envelope v2 only (tamper / replay protection) — update the extension together.

#### 0.3.6 (paired extension 0.96.4)

- **Note:** Security fix: any web page could previously run commands through the localhost door. CLI-only routes now need the local door token; CORS is limited to extension origins; non-loopback `Host` is refused.

#### 0.3.5 (paired extension 0.96.4)

- **Note:** MCP `tab_shot`—official see → act → re-check loop for agents.

#### 0.3.4

- **Note:** Fold CLI-grown nav/dom (and related) into core to close the gap with the extension; mesh, version display, peer-data fixes. Counterpart to extension 0.96.3.

#### 0.3.3 / 0.3.2

- **Note:** Clarify CLI vs long-lived **daemon** boundaries more than flashy features.

#### 0.3.1 / 0.3.0 / 0.2.0

- **Note:** **MCP** (`bmxt mcp`) and **daemon**, plus process list/kill (`system`). Entry points for LLMs and other local tools. Overlapping notes reflect rapid successive tags.

#### 0.1.0

- **Note:** First public CLI tag: join Family from a terminal and drive the browser.

---

## Related docs

| Doc | Role |
|-----|------|
| [Changelog](changelog.md) | Canonical per-version bullets (EN) |
| [Overview](overview.md) | Current technical overview / permissions |
| [Architecture](architecture.md) | Command semantics / IR |
| [BMXT-WIRE/2](spec/bmxt-wire.md) | Normative Family wire spec (0.97.1+) |
| [BMXT-SNAPSHOT/1](spec/bmxt-snapshot.md) | Normative snapshot format spec (0.97.2+) |
| [Development](development.md) | How to update release notes |
| [README.llm.md](../README.llm.md) | Consolidated LLM README (includes this overview inline) |

**Note:** Built without the GitHub API (`gh`). For PR-body detail, use the repository’s Pull requests / Releases pages.
