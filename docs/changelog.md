# Changelog

> Japanese: **[docs/ja/changelog.md](ja/changelog.md)**.
>
> Overview (versions / eras / themes) with plain notes: **[changeReport](change-report.md)**.
>
> Product semvers for the **extension** (`package.json`) and **CLI** (`hosts/cli/Cargo.toml`, tags `cli-v*`) are **independent**. Runtime compatibility is `wireProtocol` + `features` (see `sync -status`), not equal product versions.

## Sources of truth

| Surface | Path | Role |
|--------|------|------|
| Extension (current banner) | [`shared/lib/features/release-notes/release-notes.json`](../shared/lib/features/release-notes/release-notes.json) | In-window upgrade banner for the **shipped** extension version only |
| Extension (welcome history) | [`site/welcome-content.json`](../site/welcome-content.json) | Hosted welcome page history |
| CLI (GitHub Release body) | [`hosts/cli/release-notes.json`](../hosts/cli/release-notes.json) | Current CLI tag notes + required `extension` pairing field |
| This page | `docs/changelog.md` | **Accumulated** human-readable history (EN) |

When shipping a release, update the JSON SoT files **and** prepend matching sections here.

## Paired releases (CLI ↔ extension)

| CLI | Extension | Notes |
|-----|------------|-------|
| **0.4.8** | **0.97.3** | Commands confirm from the text already in the input field; Family connections wait longer for the information they need. Protocol version stays 2; update both together for the same-PC connection fixes |
| 0.4.7 | 0.97.2 | Snapshot watch and capture rules, CLI bridge copies, snapshots up to about 50 MB, `nav -scroll`, and optional standing allow for CLI / MCP. Protocol version stays 2; update both together to use the new features across devices |
| 0.4.6 | 0.97.1 | Password protection (old Family data is discarded and every device re-joins), every change from another device needs a person's approval (BMXt-gate), `| browse` → `| picker`, BMXT-WIRE/2 (`wireProtocol` 2). Update both together |
| 0.4.5 | 0.97.0 | *(release build failed; shipped as CLI 0.4.6 / extension 0.97.1)* |
| 0.4.1 | 0.96.7 | *(not released; shipped as CLI 0.4.6 / extension 0.97.1)* |
| 0.4.0 | 0.96.6 | `bmxt setup` wizard; Family envelopes v2 only — update both together |
| 0.3.6 | 0.96.4 | Security fix for the localhost door; no extension update needed |
| 0.3.5 | 0.96.4 | Recorded in `hosts/cli/release-notes.json` → `extension` |
| 0.3.4 and earlier | *(not recorded in CLI notes)* | Pairing field started at CLI 0.3.5 |

## Extension

### 0.97.3

To use the same-PC connection fixes, update together with CLI 0.4.8. The communication protocol version stays 2.

- Confirming a command uses the text already in the input field. Approval, the main prompt, list filters, setting changes, and name fields follow what you typed even when processing is slow
- `sync -status` waits until its results appear in the log before accepting the next command
- Connections to other devices wait longer for the information they need, and report a failure when that information is missing. Fixes connections that could fail depending on the environment
- In-window guidance opens GitHub

### 0.97.2

To use the CLI bridge, snapshot commands on another browser, and `nav -scroll` on other devices, update together with CLI 0.4.7. The communication protocol version stays 2.

- [Behavior change] Settings and snapshots are now always kept inside the extension as the main copy. An external folder or Obsidian Vault holds a mirror. Run `setting -reload` to read the files on disk. If you saved snapshots to an external folder or Vault in an earlier version, run `setting -reload` once so search can find them
- To use the new snapshot features and CLI bridge, also update the CLI on the same PC to 0.4.7 or later
- Added "CLI bridge" as a place to keep a copy of settings and snapshots (`setting -storage bridge` / `setting -snapshot-storage bridge`). The copy goes in a folder managed by the CLI on the same PC, and this also works in Firefox. Snapshot storage can now be chosen separately from settings storage
- Added `snapshot -watch` to keep recording a page's text. Captures of the same URL are merged, in the order they appeared, into one Markdown file. Watching runs only while the BMXt window is open; closing the window pauses it, and opening the window again resumes it. Stop a watch with `snapshot -unwatch`, and list watches with `snapshot -watch-list`. You can also start or stop a watch from the tab list view
- Added `snapshot -scan` to scroll through a watched page and capture it, so text that appears only after scrolling can be collected
- Added capture rules that save only the parts of a page you choose. Pick elements on the page with `snapshot -rule-pick`, or build a rule from suggested selectors, then add `--rule` when you save or watch
- Added `snapshot -read` to show a saved snapshot, `snapshot --open-url` to open its original page, and `snapshot --open-file` to open the file through the CLI on the same PC
- Adding `--device <device id>` to a snapshot command runs it in another connected browser. Saving, starting a watch, and other changes need approval in that browser
- Defined BMXT-SNAPSHOT version 1 for the snapshot file format and storage layout. Snapshots saved earlier can still be read
- One snapshot can now hold up to about 50 MB. If reading the page does not finish in time, BMXt reports an error. Snapshots inside the extension are now stored one file at a time, and earlier snapshots are carried over automatically
- Files now move to and from the CLI in pieces, so large snapshots can be saved to the CLI bridge. While a transfer you started is running, the prompt shows progress. Ctrl+C or closing the window cancels only the file being sent
- Showing a snapshot or previewing a capture rule displays up to about the first 2 MB, and says so when text was left out. Snapshot search shows up to 100 matching lines per snapshot
- Search results now list the same URL on separate rows for an open tab, browsing history, a bookmark, and a snapshot, and show where each hit is. On a snapshot row, you can open either the original page or the file. Search also includes snapshots saved in the CLI bridge; add `--peers` to search the snapshots the CLI keeps for every browser
- When you approve a change from the CLI or MCP, you can allow further changes from that device until this prompt window closes. Approval one request at a time remains the default. Closing and deleting are still approved one at a time. While the allow is on, the window has a red frame, and you can revoke it
- Requests from other devices, and what happened to them, now appear in the prompt log as `[sync]` lines. Change how much is shown with `setting -set log-level`. Save the whole log since the window opened with `setting -log-export`
- Added `nav -scroll` to scroll a page without clicking. It also works on tabs in other devices
- Added `--paths` to `dom -list` so each row can include the element's path on the page. Listing a tab in another device includes paths by default
- When another device has not allowed reading its pages, the guidance now shows this device's ID, which that device uses to allow it
- Only the prompt window now holds connections to the Family and the CLI, which prevents the same connection from being opened twice
- Fixed the first ↑ / ↓ key not showing command history, for example right after opening the prompt

#### Large snapshots and chunked file transfer (§51)

- A snapshot now holds up to about 50 MB. `snapshot -save` no longer saves only the beginning of a slow page; it reports a timeout instead
- Files sent to and read from the CLI bridge travel in chunks with the new `file_transfer` feature and are checked with SHA-256. This fixes saves of files over about 49 KB failing with `storage bridge send failed`. An older CLI is reported as needing an update
- While a snapshot or settings command you ran moves files, the prompt shows progress and waits. Ctrl+C or closing the window discards the file in transit and keeps finished files and the internal snapshot. Automatic watch saves and CLI / MCP saves transfer in the background
- Internal snapshots, watch registrations, and the watch cache moved to IndexedDB (`bmxt_snapshots`), one record per file. Existing data is migrated on first use. BMXT-SNAPSHOT stays at version 1
- `snapshot -read` shows at most 2 MB and points to `--open-file` for the rest. Remote reads say when text was left out. Search reports up to 100 matching lines per snapshot, or 3 lines for an empty pattern
- The CLI records each snapshot in `snapshots/index.json` as it lands, refuses to overwrite snapshots of an unknown version, and sends `settings_apply` in smaller chunks

#### Activity log levels (§50)

- `[sync]` activity lines now have a severity (`warn` · `info` · `debug` · `trace`), and the prompt shows `info` and above by default, so keepalives and other routine traffic no longer scroll by
- New `setting -set log-level warn|info|debug|trace|default` (also in the settings picker) changes the threshold. `setting -log-export` still saves every line
- The CLI stores and lists `log-level`. No wire change

#### Standing allow for CLI / MCP and the activity log (§49)

- Approving a change from a CLI peer (including MCP) or an unknown device now offers `1` run once or `2` allow that device's changes **until this prompt window closes**. One-at-a-time approval stays the default. The allow covers every route through that CLI and ends when the window closes or reloads, the device disconnects, the key is locked, or you revoke it. Closing and deleting are still approved one at a time
- A red frame marks the window while such an allow is active, `*` precedes the name of each connected device whose changes run without asking, and the grant bar (now "Standing allows") revokes it. Granting, use, and revocation are recorded in `sync -audit`
- The prompt log shows `[sync]` activity lines for everything received from other devices: the request, the decision, and the result. Passwords, confirmation codes, typed page text, and page contents are left out
- New `setting -log-export` saves the window's whole log, including cleared lines, as `bmxt-prompt-log-YYYYMMDD-HHMMSS.txt`
- The CLI's MCP description explains the new choice, and the REPL points `setting -log-export` to the extension. No wire change

### 0.97.1

**Breaking — back up first, then update the extension and CLI 0.4.6 together** (see [sync → Password protection](commands/sync.md#sync-password)). 0.96.7 and 0.97.0 were not released (the 0.97.0 AMO submission could not be redone under the same version); their changes are included here.

- [Important / breaking] The key shared between connected devices (Family) is now protected by a password that only you know. Earlier Family data is not carried over: after you confirm, it is discarded and every device must join the Family again. Update the extension and the CLI (0.4.6 or later) at the same time
- Added the `password` command to manage your password (`password -set`, `-unlock`, `-lock`, `-change`, and more). The password is typed only in a dedicated password field, never on the prompt line, and is never stored or shown
- Changes requested by other devices, the CLI, or MCP (opening, closing, or moving tabs, and so on) now run only after a person approves them in this browser. Approval happens in an approval view that opens next to the prompt when a request arrives
- Other devices can no longer read page content in this browser by default. Allow it per device with `sync -allow`, and revoke it with `sync -deny`
- Introduced BMXt-gate, which decides on and records every request from other devices; review the records with `sync -audit`
- `sync -setup` / `sync -connect` are now step-by-step dialogues in the prompt instead of a panel
- Added `tab -pull` to bring tabs from another device into this browser. Moving another device's tabs into this browser from the tab list view (`tab -list --peers | picker`) also works now
- Added `tab -pin-on` / `tab -pin-off` to pin and unpin tabs (also from the tab list view and through pipes such as `tab -list | tab -pin-on`)
- Added remote nav to drive another device's tab with nav (`nav -enter --device <device id> --tab <tab id>`). Typing stays in your prompt and only the finished text is sent. Whether this browser accepts it can be switched with `sync -remote-nav`
- [Breaking] The pipe that opens a list in a selection view was renamed from `| browse` to `| picker`
- The candidate menu now filters by substring from the first character (matches at the start are listed first)
- Arguments such as group names, display names, and URLs now honor quotes (`'…'` / `"…"`) and escapes; fixed extra symbols being added to tab group names
- Defined the communication spec between devices (BMXt-wire) and updated it to version 2: text lengths are now counted in UTF-8 bytes, so you can send at least as much Japanese or other text as before
- URLs that contain control characters are now refused instead of opened
- `nav help` now shows how to use the nav command
- Ended support for phone / mobile browsers; BMXt is now for desktop browsers only
- Firefox: `translate -on` now shows guidance instead of turning on, because Firefox has no built-in translator
- Firefox: fixed the launch shortcut not working on some sites, such as Wikipedia

The details below are grouped by the order in which the work was done. Where two items differ, the later one wins (for example, the approval picker replaced the approval panel and its buttons).

#### UTF-8 lengths and BMXT-WIRE/2 (§40)

- Every length limit, on the wire and locally, is now counted in UTF-8 bytes, the same way in TypeScript and Rust. Limits for free text were multiplied by 3 (one UTF-16 code unit is at most 3 UTF-8 bytes), so every value accepted before is still accepted; fixed-format ASCII values (codes, MACs, ids) keep their numbers
- `wireProtocol` is now **2** and the spec is named **[BMXT-WIRE/2](spec/bmxt-wire.md)**. A mismatch is still only a warning, but a protocol-1 peer may reject a value longer than its old limit, so update every device
- Frame and chunk caps (`INBOUND_MESSAGE_MAX_BYTES`, `WIRE_SOFT_CAP_BYTES`, `SETTINGS_APPLY_CHUNK_BYTES`) keep their numbers. Senders replace unpaired surrogates with U+FFFD and split text only between characters
- Messages about limits now say "N bytes in UTF-8 (about M Japanese characters)"

#### Other changes

- Remote nav: an overlay operation (`move`, `click`, `key`, `jump_query`, `apply_typing`) that arrives while no lease is active is refused with `no_lease` instead of run, for senders that announce the new `nav_lease_ctl` feature. The controller then re-arms the lease and re-sends the operation once ([BMXT-WIRE/2 §6.2](spec/bmxt-wire.md))
- URLs that contain control characters are refused when opening or sending them
- New `nav help` shows the nav manual (also listed in `help`)
- Firefox: on pages whose `accesskey` takes Alt+Shift+C (for example Wikipedia), the https content script now catches the launch / reset shortcut and asks the background to run it

#### BMXt-gate and the approval picker (§38)

- The gatekeeper for requests from other devices is now called **BMXt-gate**, modeled on SELinux: one Rust policy (`bmxt-security`) decides allow / hold / deny **and** whether a person may grant a permission right now (approve a held request, give a time-limited window, `sync -allow`); refusing (`Deny`, `sync -deny`) always works. The approval check that used to live in two TypeScript places now comes from that policy
- Inbound handlers and held-request execution accept only a request BMXt-gate has admitted (a type nothing else can create, single-use, checked at run time too), so a new inbound path cannot bypass the gate
- New **audit log** and **`sync -audit`**: one record per decision (time, device, request type, verdict, whether approval `!!!>` was active, reason token). Tokens only — no URLs, typed text, or page content — stored the same way in every language; up to 500 records / 30 days; MAC under the password-derived key (a log that was edited restarts with a "tampered" record). Routine replies, plain reads and passive navigation are not recorded
- **Rust decides, TypeScript only shows and executes (§38.E–H):** a new Rust state machine (`bmxt-gate`) takes the raw stored values and each event (inbound request, approve, deny, expiry tick) and returns what to do (run, reply, notify, store, show, set a timer). Request classification, sender kind, vault status, grant and audit MAC checks, the hold queue, failure replies and held-request summaries all moved out of TypeScript; a request runs only from a Rust "run" instruction. New CI check `check:security-host-blind`; new fuzz targets `security_gate_step` / `security_gate_view`. The WASM size budget is now 1 MiB (634 → 786 KiB)
- **Sealed roster (§38.F):** the Family roster now carries a MAC under the password-derived key. A peer counts as a browser (and can be offered a time-limited window) only from a sealed roster; a roster saved while Locked or edited afterwards makes every peer "unknown" until the next pairing or mesh update re-seals it. A password change re-seals grants, the audit log and the roster
- **Fix:** mesh peer announcements no longer reset a roster member's recorded browser to "unknown", which had silently disabled that peer's time-limited window
- **Roster updates decided in Rust (§38.K step 1):** adding a device to the Family roster (pairing, invite, CLI setup, mesh announce) is now merged and sealed by `bmxt-gate`. A recorded browser kind is carried over only from a sealed roster that verifies; members of an unsealed or edited roster stay listed but as "unknown", so re-sealing can never turn an unverified entry into a trusted browser. The roster is capped at 256 devices. `check:security-host-blind` now also fails when TypeScript builds or seals a roster; new fuzz target `security_gate_roster_upsert`
- **Vault operations and the `password` dialogue decided in Rust (§38.K steps 2–3):** creating, unlocking, locking and changing the password, the Family inside the vault, invites, staged joins, the approval session, the legacy purge and `password -reset` now run as one Rust state machine (`bmxt-vault`): it gets the raw stored values and returns what to store; TypeScript only reads, writes and supplies randomness. The `password` dialogue steps, answer handling and message choice moved to Rust too; the extension keeps the typed password only between the steps that need it and never stores it. Behaviour changes: a refused operation stores nothing (before, a missing session area could leave a half-written vault); `password -change` is refused while old or newer data is stored and keeps approval only when the key was Open; vault operations in one context are serialized. `check:security-host-blind` now also fails when TypeScript writes vault slots, calls the low-level vault crypto or re-adds dialogue rules; new fuzz targets `vault_op` / `password_dialogue`. WASM 786 → 880 KiB (budget 1 MiB)
- **`sync -setup` / `sync -connect` dialogue decided in Rust (§38.K step 4):** the steps, the reading of answers, pasted codes (`bmxt-inv2.…` / `bmxt-rtc1.…`) and ticket files, the vault-state checks and every message now come from one Rust state machine (`bmxt-sync`). Each step returns either the next question or one request for the extension (create the invite / offer / answer, connect, copy, save or open a file, run the password dialogue), whose result goes back to Rust. A peer name or saved file name with control characters is never shown. `check:sync-host-blind` (new, part of `verify`) fails when TypeScript chooses dialogue messages, steps or code reading again; new fuzz target `sync_dialogue`. WASM 880 → 917.3 KiB (budget 1 MiB)
- **Sync connect and the automatic mesh decided in Rust (§38.K step 5):** whether `sync -connect` may target a device, whether an incoming handshake code is accepted (role, Family, addressee, replay, code generation), whether the localhost listener may connect, how a vault lock or unlock affects connections, and every automatic-mesh rule (who offers to whom, which peers are live or busy, the offer retry budget, forwarding or accepting a relayed `mesh_signal`) now come from `bmxt-sync`. The CLI uses the same mesh rules, so it now applies the extension's limits to relayed signals (Family id of at least 8 characters, SDP up to 32000 characters, ICE entries of 1–4096 characters). The extension only runs WebRTC and storage. Handshake refusals for old, newer, expired or replayed codes are now shown as messages instead of raw keys, and the localhost listener says when Family sync is OFF. `check:sync-host-blind` now also covers the sync service and auto-mesh; new fuzz target `sync_decide`. WASM 917.3 → 941.9 KiB (budget 1 MiB)
- **Command execution decided in Rust (§38.K step 6):** what remained of command meaning in TypeScript moved to `bmxt-core`: the `tab -send` / `bookmark -send` payloads (URLs, group, parent, open / save) for the prompt, pipes and the CLI; which UiActions need Family sync ON; `history -delete-range` bounds; pipe consumer arguments (no TypeScript fallback any more); `setting -set` values; imported `settings.json` bundles; the match fields of every `-list` line; closed values for UiAction modes and targets (new manifest `enum` field type, checked by Rust before a UiAction is sent); and what a tab picker selection means (move insert slot, the next tab outside the moving set, local / peer / mixed selection, Family send destination). Behaviour changes: a date-time bound without `Z` / `±HH:MM` is refused, as is `--to` before `--from`; more than 20 send URLs, a send group title over 64 characters, or more than 200 bookmark ids / history URLs are refused (the CLI now refuses these up front too); non-http(s) tokens are dropped from `tab -send`; pipe `bookmark -send` / `-add` / `-move` sanitize `--parent` and `--group`; a pipe the Rust classifier cannot read is refused; `sync.bookmarkSend.noUrls` is shown as a message instead of a raw key; the CLI `setting -set` font family now accepts `_` and a font size no longer accepts `+12` (same rules as the extension); a settings bundle may only name image files inside the bundle with an allowed extension. New `check:dispatch-host-blind` (part of `verify`) fails when TypeScript decides any of these again; new fuzz targets `core_time_bound`, `core_setting_set`, `core_settings_import`, `core_list_line`, `core_tabs_selection`. WASM 941.9 → 1007.6 KiB (budget 1 MiB)
- **Peers name themselves (§38.K):** `peer_announce` now carries the sender's own browser kind and display name (optional fields; older peers ignore them, no `wireProtocol` change on its own). The receiving browser records them in the sealed roster, so a Family browser can be offered a time-limited window in real use (before, only test-seeded rosters had browser peers). Unknown kinds never erase a recorded one. `sync -setname` re-announces at once, so peers show the new name in the approval prompt and `sync -members`. The CLI declares no kind
- **Fix:** the audit log no longer carries forward a stored record that fails validation; such a log restarts with a "tampered" record instead of silently refusing every new record
- **Approval picker (§38.L) replaces the approval panel:** held requests (CLI, MCP, other browsers) are listed in a `hold` picker column with its own detail bar. It opens beside the prompt when a request arrives without taking focus, and closes when nothing is waiting. Approval is keyboard-only inside the column: move there like any picker, choose the request with ↑↓, type `approve` at the column's prompt, then the **confirmation code** shown for that request (4 characters; 3 tries), and for browser peers pick 1 once / 2 15 min / 3 1 hour / 4 until the browser closes; `deny` refuses. The buttons are gone. The dialogue is Rust (`bmxt_gate::hold_prompt`), and the gate checks the code again before anything runs (a wrong code is audited as `confirm_mismatch`); the code is never sent to the requester. `approve` is not a command of the main prompt, compound lines, the door, MCP or peers. Approval still needs `password -session 5|15`. `check:security-host-blind` now also fails when TypeScript approves or denies outside the picker prompt or compares the code; new fuzz target `security_hold_prompt`. WASM 1007.6 → 1000.4 KiB (`bmxt-gate` built for size)
- **`| browse` is now `| picker` (breaking):** the pipe consumer that opens a list column is renamed to match what it opens and to avoid confusion with "browser". `browse` and `| browse` are no longer recognised (unknown command / unknown pipe consumer); completion, help, usage, the tutorial and the CLI REPL use `| picker`. Saved tutorial progress moves to the new id `tab-list-picker`. The WASM size budget is now 2 MiB
- **The approval picker is a sub-prompt (§38.N):** everything needed to approve now happens in the column's own prompt. When approval is closed, `approve` asks for 5 or 15 minutes (Enter = 5) and then the password in a masked field (never echoed, never kept in history; empty or Esc cancels; 3 tries), opens the session there and continues with the confirmation code and, for browser peers, the grant choice. A typed visible line in the password step cancels instead of being read. While the column answers a request, that request's clock stops (at most 5 minutes in total) and restarts with the time that was left when the dialogue ends or is cancelled, or when the column closes. Wire (optional fields, no `wireProtocol` change on its own): mutate requests may carry `waitExtends: true`; `hold_notice` gains state `paused` with `waitMs` (≤ 360 000); new constants `SECURITY_HOLD_PAUSE_MAX_MS` (300 000) and `SECURITY_HOLD_NOTICE_WAIT_MAX_MS`. The clock stops only for requests from senders that set `waitExtends` (this CLI and extension); others keep 60 s. Senders extend their reply wait to `waitMs` + 30 s on `paused`; the CLI exec / hub RPC wait (door, `bmxt exec`, MCP) is now 420 s. `check:security-host-blind` also fails when TypeScript stops / restarts a hold clock outside the picker prompt or reads the pause / password-attempt limits; fuzz targets `security_hold_queue`, `security_gate_step` and `security_hold_prompt` check the new steps. WASM 1000.5 → 1017.0 KiB
- **The approval column looks like a prompt (§38.O):** its bottom is now a small terminal in the style of the main prompt — the opening question (approve / deny / help) and whether approval is open, the dialogue log, and a `hold> ` line with a caret instead of a boxed search field. The request card no longer shows `waitExtends` or fields whose value is unset (`null` / `""`).
- **Picker sub-prompt frame (§38.P):** a reusable frame gives a picker column its own prompt — log, input line with a caret and native editing (←→, Home/End, IME), candidate menu with per-word help, masked field — and one adapter per column supplies the meaning (`side-picker/subprompt/`; template `manifest/templates/picker-subprompt-adapter.steps.md`). The approval column is the first adapter: Rust offers the words of each step (`approve` / `deny` / `help`; 5 / 15; grant 1–4; `cancel`) through the new WASM export `security_hold_prompt_candidates`, never the confirmation code or the password. Tab fills / cycles and never submits; no history is kept. WASM 1017.1 → 1019.1 KiB
- **The approval column is one terminal (§38.Q):** the request list and the request card are gone; the held requests are printed as plain log lines (sender, request, fields, reason, confirmation code, time left; a `*`-marked list when more than one waits), followed by the dialogue and the `hold>` line in the same scroll, like the main prompt. The candidate menu sits under the prompt line. No change to the dialogue, the gate or the wire.
- **Picker prompt candidate menu keys match the main prompt (§38.R):** ↓ / Tab next (wraps), ↑ previous (closes the menu on the first item), Shift+Tab previous, Esc closes the menu (it stays closed until Tab, a new question or a submit). Enter puts the highlighted word on the line; Enter again — or Enter on a line that already is the word — submits. With the menu closed, ↑↓ choose the request and Esc behaves as before.
- **Readability (§38.S):** the approval sign `!!!>` is shown on the main prompt only; picker prompts always end with `>`, and the code step reads `[enter the confirmation code]>`. The confirmation code line and the typed code are bold. Terminal log and prompt lines (main and picker) use line height 1.5 (new CSS variable `--bmxt-line-height`; was the browser default / 1.35).
- **Fix — picker prompt typing and menu placement (§38.T):** after a click in the column (e.g. on the candidate menu) typed characters were lost; the hidden input now takes focus back on the next key or on a mouse-up without a selection. The candidate menu is always fully inside the column (the log scrolls up by the menu and prompt height); when the menu closes, the moved-up log stays where it is until you scroll up.
- **Fix — select and copy in the picker prompt (§38.U):** log and prompt text in the approval column can be drag-selected and copied with Ctrl/Cmd+C (previously a press moved focus to the hidden input and cleared the selection, and Ctrl+C was taken as cancel). Ctrl/Cmd+V pastes into the prompt line.
- **New `tab -pull` — pull tabs from another device (§38.V):** `tab -pull --device <id> --tab <tabId…> [--window <id>] [--before <tabId>] [--group <groupId>|--ungroup] [--close]` opens a Family peer's tabs on this browser at that spot (background tabs; http(s) URLs only; URLs come from the peer's own tab list). The peer tabs are **kept** by default; only with `--close` does it then close the tabs that actually opened, as a separate request the peer holds for approval. In `tab -list --peers | picker`, `move` of tabs from one peer onto a local window / group / tab now builds and submits this line (`move --close` adds `--close`) instead of failing with "move destination is not on the same remote device"; the picker only assembles the line (arguments decided in Rust, `tabs_picker::selection` op `pullDest`). The CLI refuses `tab -pull` (no tabs to open into). Moves between two other devices still refuse, with a clearer message
- **BMXT-WIRE §9.1 — destructive operations are explicit opt-in:** `close_tabs` / `close_windows` / `close_group` and bookmark `remove` are marked `destructive: true` in `bmxt-sync-wire.json`. They are sent only on an explicit declaration (a close / remove command or `--close`), never by default, a setting or inference; always as their own held request; and after a partial success only for what succeeded. Codegen rejects a destructive op marked `policyPassive` and emits `SYNC_BUS_DESTRUCTIVE_OPS` / `DESTRUCTIVE_OPS`; the new `check:wire-destructive` (part of `verify`) fails CI when a destructive op is built outside the explicit-command senders or a close-after flag turns on outside the `--close` parsers. No wire bytes change; no `wireProtocol` change on its own

#### Password and sync setup as prompt commands (§37)

- New `password` command replaces the password panel: `password -status`, `-set`, `-unlock`, `-lock`, `-change`, `-session 5|15`, `-join`, `-purge-legacy`, and `-reset` (start over after a forgotten password). The password is never an argument: for that one question a dedicated password field (`type=password`) replaces the prompt line, and its input is never shown, logged, or added to history or completion
- `sync -setup` and `sync -connect <deviceId>` are prompt dialogues instead of the wizard panel: numbered choices, `c` copy / `s` save a ticket file / paste or `o` open the peer's file, `b` back, Esc cancel. They ask for the password first when the vault is locked or unset, and run the invite join in the same dialogue. Codes are logged only as a prefix and length
- The bar above the prompt and the approval panel now name the `password -…` command to run
- Terms: the **key** is **Locked** / **Open** (was "locked / unlocked"), and the approval session is called **approval**. While approval is active the prompt sign is `!!!>` instead of `>` (not `#`, which already marks tab references `#t:` and picker marks; a symbol rather than a localized label, so stored logs have one form), and command echoes in the log keep the sign shown when they were entered
- Closing the BMXt window ends approval (it belongs to that window). The key stays Open (Family sync keeps running) until `password -lock` or a browser restart. A newly opened BMXt window never starts with a session

#### Password protection (§36)

- **Breaking — back up first, then update the extension and the CLI together:** the Family key is now encrypted with a BMXt password (Argon2id → AES-256-GCM). The old plain-text Family is **discarded, not migrated**: on first start `password -purge-legacy` lists what will be removed (Family membership, roster, discovery cache, read grants, time-limited windows) and what stays (device id, display name, UI settings), suggests `setting -export`, and removes nothing until you confirm. Then set the password, create a new Family on one device, and re-join every other device
- The password is entered only in a dedicated password field (`type=password`; see §37) — never on the prompt line. Use the same password on every browser and the CLI. A browser is locked again after it restarts; while locked, Family sync stops and the bar says what to do. `password -lock` disconnects at once
- Invites are `bmxt-inv2.…`, encrypted with the password. `sync -pair <code>` stages the invite and `password -join` asks for the password; old `bmxt1.…` codes and codes from another key generation are refused with guidance
- **Approval session** (5 / 15 min) opened with the password: approving held requests, time-limited windows, and `sync -allow` need an open session; Deny and `sync -deny` always work
- Read grants and time-limited windows are MAC-protected; edited grants count as none and a warning bar appears. `bmxt setup` needs the browser unlocked first
- A forgotten password cannot be recovered — see [sync → Forgot the password](commands/sync.md#sync-password-forgotten)

#### Human approval for every peer change (§35)

- **Breaking (update the CLI together):** every state-changing request from a Family peer or the CLI (open / close / activate / move tabs, `nav -click|-type`, bookmark changes, …) is **held** on this browser and shown in an approval panel under the prompt. Nothing runs until you click **Approve** (Enter at the prompt never approves; the button arms after a short delay). Deny or a 60 s timeout tells the sender why
- Browser peers can be approved for a time-limited window (15 min / 1 h / until the browser closes); a bar shows active windows and revokes them. CLI peers are approved one request at a time. Approvals are never forwarded between peers
- Reading this browser from another device (`dom -list`, `tab -shot`) is now **denied by default**. New `sync -allow <deviceId> --dom|--capture|--all` and `sync -deny <deviceId> [--dom|--capture|--all]`; `sync -members` shows the grants
- Senders show plain guidance for denied, expired, or not-allowed requests
- Security policy lives in a separate Rust crate (`bmxt-security`, via WASM); wire feature `security_grants`, `hold_notice`, optional `reason`

#### Wire spec, remote nav, and desktop focus (planned as 0.96.7)

- Phone / mobile browser support ended: the `host-ui` setting and the mobile UI (soft key bar, tap-to-select candidates) were removed. Leftover `hostUiMode` / `extraKeysMode` values are ignored on import. Firefox no longer declares `gecko_android`
- Candidate menu: substring matching from the first character (prefix matches ranked first; shared with the CLI via bmxt-core)
- Added `tab -pin-on` / `tab -pin-off` (`[<tabId>…] [--device <id>]`; no id = operation-target tab; also as a pipe consumer, e.g. `tab -list | tab -pin-on`). The tab picker action menu offers pin / unpin
- Arguments such as group names, display names, and URLs honor quotes (`'…'` / `"…"`) and escapes; fixed extra symbols being added to tab group names
- Defined **[BMXT-WIRE](spec/bmxt-wire.md)** (version 1 at the time; version 2 in this release, see below), the normative Family DataChannel spec, generated for TS and Rust from `shared/manifest/bmxt-sync-wire.json`: strict frame reader, frames whose `from` does not match the DataChannel peer are dropped, idempotency keys, disconnect rules, and runtime `capabilities` on `peer_announce`
- Remote nav: `nav -enter --device <id> --tab <tabId>` drives nav on a Family peer's tab. Typing (and `translate -on` in Chrome) stays in this prompt; only the committed text is sent. The candidate menu offers peers that accept remote nav, then their https tabs
- Added `sync -remote-nav [--on|--off]` to allow or refuse remote nav from peers (default on)
- `translate -on` explains instead of enabling where the built-in Translator is missing (Firefox)

### 0.96.6

- **Breaking:** Family envelopes are v2 only (pairs with CLI 0.4.0)
- New static content script on `http://127.0.0.1:17653/setup*` / `http://localhost:17653/setup*` for `bmxt setup` (claim, Family join, prompt window opened only by a page button)
- Accepts a one-time settings push from the CLI during setup (previous settings kept in `bmxt_ui_settings_pre_setup_backup_v1`); `setting -restore-setup` restores them
- With external (FSA) settings storage, a failed external write during setup switches storage to internal so the pushed settings take effect
- Compat features `envelope_v2`, `setup_session`, `settings_apply`
- New `setup` command in the prompt: Tab completes `setup` / `--answers` / `help`; `setup help` shows the setup-wizard manual (also listed in `help`); `setup` itself prints guidance to run the wizard in a terminal
- Firefox: the host-permission request from the toolbar / shortcut now also asks for the local door origins (`http://127.0.0.1:17653/*` · `http://localhost:17653/*`); without them the `/setup` content script does not run
- Fix: opening the BMXt window no longer focuses an unrelated window when a stored window id was reused after a browser restart

### 0.96.4

- Added `tab -shot` to capture a DOM schematic (JPEG) and a path inventory that helps MCP / LLM visual browser control
- The same capture works for tabs on Family peers you are connected to

### 0.96.3

- Implemented automatic reconnection to the local WebRTC hub and ON/OFF switching for local sync (changes apply immediately)
- Standardized on command-as-source-of-truth normalization (nav / dom / close and others), with picker line assembly aligned
- Implemented multi-peer support for page close (close)
- Added delayed scan and infinite-scroll support to the dom command
- Made operating other WebRTC peers available from the extension as well
- Implemented extension ↔ CLI version compatibility checks
- Fixed browser mesh reconnect failures and hardened recovery
- Fixed the connection target as a banner UI above the prompt and labeled the connected hub type

### 0.96.1

- Improved search command processing
- Removed obsolete code
- Added a setting to show effects while typing text
- Improved the setting command implementation
- Implemented a system check feature
- Implemented pickers for the bookmark and history commands
- Generalized the picker and reviewed its operating scope
- Miscellaneous detail fixes across the board

### 0.9.5

- Reviewed UI detail behavior and internal command and collaboration processing specifications

### 0.9.4

- Fixed processing results to display icons
- Reviewed UI detail behavior
- Reviewed internal command processing specifications

### 0.9.1

- Fixed and adjusted how search command results are displayed
- Adjusted group preservation when moving tabs between profiles via sync
- Added links to the official site and support LLM when the prompt starts

### 0.9.0

- Fixed filter-search behavior in the tab command picker
- Implemented cross-process collaboration via WebRTC

### 0.8.7

- Implemented command descriptions in the candidate menu
- Implemented a tutorial for learning how to use BMXt

### 0.8.5

- Required host_permissions enable in-page actions without a page reload
- In-page scripting limited to https (nav / dom / search --page / snapshot)
- RUN_CMD / NAV_CONTROL accepted only from extension UI pages
- More reliable verification through revised test approach

### 0.8.4

- Improved picker behavior in search commands

### 0.8.3

- Fixed a caret-handling bug for Japanese text in the prompt that caused the display to disappear

### 0.8.2

- Implemented UI support for smartphone use, now that Chrome extensions are available on Android Vivaldi

### 0.8.0

- Improved the in-tab float prompt so you can use it alongside the popup window
- Standardized inter-command and candidate-menu specifications, with matching refactoring
- Renamed the picker command to browse
- Detail bars (tab and others) can now be closed with Ctrl+C
- Upgraded to TypeScript 6 and applied minor code fixes
- nav: show identity label (kind:key) under the cursor; incremental attribute jump with /; learn origins after successful activate
- Started implementing direct tab operations via independent commands (tab, back, reload, and related) without relying on browse
- Internal: moved the command-interpretation core to Rust/WASM; UI focuses on display and browser API execution
- Renamed tabs to tab. Moved history, reload, and tab close from nav to tab (nav keeps -enter/-exit/-windowclose)

### 0.7.5

- Adjusted tabs mode picker behavior
- Added selectable export destinations for setting data
- Implemented snapshot: save web pages as Markdown to a directory of your choice
- Refactored the dom picker: existing behavior is `--normal`; added `--with` with fixes and improvements
- Added support for running multiple commands with `&&`

### 0.6.9

- Externalized the welcome page to reduce package size
- Migrated the framework from Plasmo to WXT and package management from npm to pnpm
- Revised tabs mode picker interaction for a more intuitive flow with less hand and eye movement
- Repository-wide refactoring as part of the framework migration
- Removed WASM-based SQLite, which had been causing performance degradation

### 0.6.0

- Changed the extension window to a dedicated popup window without a tab bar
- Implemented SQLite caching for search mode alongside the search refresh and job-based execution model

### 0.5.6

- Audited remaining bilingual (Japanese/English mixed) UI after locale switching was added, and applied locale rules consistently
- UI adjustments in tabs mode
- Removed the split command to make better use of screen space; added session switching UI via the session command

### 0.5.3

- Split extension shortcuts into launch (**launch-bmxt**, default **Shift+Alt+C**) and reset (**reset-bmxt**, default **Shift+Alt+R**)
- Implemented the **setting** command to customize, save, and load extension appearance
- Added favicon display in tabs mode and fixed display issues around tab titles
- Revised picker interaction across commands for a more intuitive flow with less hand and eye movement
- Updated related interaction systems (detail bars, column focus, and related flows) to match the new picker model
- Major overhaul of search mode

### 0.4.6

- Fixed an issue where new tab groups could not be created in tabs mode

### 0.4.5

- Cleaned up npm dependencies
- Renamed the find command to search (mode) with enhancements — search results can be subdivided so you can jump directly to each element
- Tab picker: window and tab group tree rows can be expanded and collapsed
- Added tab -setting -page-active (--auto / --manual) to toggle automatic tab activation when moving the highlight

### 0.4.1

- Miscellaneous internal fixes
- Fixed a bug affecting text input in nav mode
- Removed the translation side picker; translate assist is now prompt preview and nav typing only

### 0.4.0

- Fixed bugs in nav mode behavior
- Added translation assist (`translate -on` / `translate -off`)
- Adjusted Tab completion menu behavior
- Fixed welcome page open behavior

### 0.3.8

- Show a welcome page when the extension version is upgraded
- Fixed tabs mode filtering so keyboard focus no longer jumps to the list unexpectedly
- Revised mouse interaction: text in the prompt and log can be selected while keeping keyboard-first operation as the default
- Improved in-browser cross-search (`search`)
- Improved Tab completion menu behavior

### 0.3.5

- Removed Rust to reduce package size
- Added the `:edit` subcommand in tabs mode for editing tab groups and window names
- Implemented IME-style input assistance while typing commands
- Moved list pickers for all commands to side columns beside the terminal and revised picker interaction (`Esc` returns to the prompt; close a column with `<cmd> -exit -list`)
- DOM list picker: focus rows with arrow keys and scroll the target page to the matching element
- Added nav mode: virtual cursor overlay on the active tab (`nav -enter`; Alt toggles ON/OFF; arrows move; Enter click/type)

## CLI (BMXtCLI)

GitHub Releases: tags `cli-v*` · [releases](https://github.com/UNRsports/bmxt/releases).

### 0.4.8

Paired extension: **0.97.3**

- On the same PC, a connection replaces the name a peer advertises with this device's information. Same-PC pairing still works when that named information is unavailable
- Connections wait longer for the information they need, and fail when none is found
- To use these fixes, update together with extension 0.97.3 and restart `bmxt daemon`

### 0.4.7

Paired extension: **0.97.2**

- Snapshot commands can now run in a connected browser (for example `snapshot -watch <tabId> --device <id>`). Saving, watching, reading, and rule commands other than picking elements on the page work from the REPL, `bmxt exec`, and MCP. `--device` can be omitted when only one browser is connected. Saving, starting a watch, and other changes wait for approval in that browser
- Added support for "CLI bridge". When the extension on the same PC uses `setting -storage bridge` or `setting -snapshot-storage bridge`, the CLI saves a copy of its settings and snapshots in `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/`
- File transfers with the extension now go in pieces, so snapshots of up to about 50 MB can move through the CLI bridge. A file is saved only after its size and contents match, and a transfer that stops partway is discarded
- Searches sent from the extension now include the snapshots the CLI bridge keeps for each browser
- The CLI now handles `snapshot --open-file` from the extension and opens the snapshot Markdown file in the OS default app
- Bridge snapshots can also be opened from the CLI. `snapshot --open-file --store bridge --path <path>` opens the file in the default app from the REPL and prints its contents with `bmxt exec`. `snapshot --open-url` opens the original page in a connected browser
- Added support for BMXT-SNAPSHOT version 1, which defines the snapshot file format and storage layout
- When `snapshot -read` or a capture-rule preview runs in a connected browser, it shows up to about the first 2 MB and says so when text was left out
- `search -list` results now show where each hit is (an open tab, browsing history, a bookmark, a snapshot's storage location, and so on)
- Added `nav -scroll --tab <tabId> --up|--down [--selector <selector>] [--step <vh>] --device <id>` to scroll a page without clicking; it does not wait for approval
- `dom -list` and MCP `dom_list` now include each element's path on the page by default (extension 0.97.2 or later)
- In extension 0.97.2, when approving a change from the CLI or MCP, you can allow further changes from this CLI until that prompt window closes. Approval one request at a time remains the default, and closing and deleting are always approved one at a time. The MCP descriptions were updated to match
- When reading a page is not allowed, the guidance now shows this CLI's device ID, which the browser uses with `sync -allow`
- `setting -set log-level` can now be stored and listed (it changes how much `[sync]` activity the browser prompt shows). Running `setting -log-export` in the REPL points you to the extension
- `bmxt setup` now sends settings in smaller pieces, so larger settings can be transferred
- To use the new snapshot features and `nav -scroll`, update together with extension 0.97.2 and restart `bmxt daemon`

### 0.4.6

Paired extension: **0.97.1**

**Breaking — update together with extension 0.97.1.** 0.4.1 was not released and the 0.4.5 release build failed; their changes are included here.

- [Important / breaking] The Family key is now stored encrypted with a password that only you know. Earlier unencrypted Family data is discarded after you confirm on the terminal, so you need to join the Family again. Update together with extension 0.97.1
- Added `tab -pin-on` / `tab -pin-off` to pin or unpin tabs in a connected browser (`tab -pin-on <tabId>… --device <id>`, or via a pipe such as `tab -list --device <id> | tab -pin-on`)
- REPL candidate menu now uses substring matching instead of prefix matching (filters from the first character; prefix matches are listed first)
- Arguments such as group names, display names, and URLs now honor quotes (`'…'` / `"…"`) and escapes; fixed extra symbols being added to tab group names
- Removed the `host-ui` setting following the end of smartphone support (existing settings files still load)
- Traffic between connected devices now follows the BMXt-wire specification; messages whose sender does not match the connection are dropped
- Fixed a crash, found by fuzz testing, when receiving a Family message with a malformed expiry time
- `bmxt`, `bmxt setup`, `bmxt daemon -start`, and `sync -pair` now ask for the password on the terminal (input is not shown, and is never taken from arguments, environment variables, or MCP)
- Login autostart does not unlock, so an autostarted daemon shows guidance and exits; run `bmxt daemon -start` in a terminal
- Changes to a browser requested through MCP or `bmxt exec` are now held until a person approves them in that browser. A `reason` you pass is shown in the approval view. `bmxt mcp --allow-mutations` was removed (it is accepted and ignored)
- Lines that change the CLI itself (`setting -set`, `sync -setname`, and so on) can no longer be run through MCP or `bmxt exec`; run them in the REPL
- [Breaking] The pipe that opens a list in a selection view was renamed from `| browse` to `| picker`
- Text lengths exchanged between devices are now counted in UTF-8 bytes, and the communication spec was updated to BMXt-wire version 2
- When `nav -enter` drives a tab in a connected browser, operations that arrive late after the connection dropped are no longer run
- URLs that contain control characters are now refused
- `nav help` now shows how to use the nav command
- Prebuilt macOS binaries are no longer published (the maintainer cannot test on a Mac); Releases attach only Linux x86_64 and Windows x86_64 builds

#### Wire and nav (§40)

- Lengths are counted in UTF-8 bytes and `wireProtocol` is **2** ([BMXT-WIRE/2](spec/bmxt-wire.md)); the settings push is split with `bmxt_text::split_utf8`, never inside a character
- `nav -enter` arms a lease (`leaseMs`, heartbeat every 5 s) when the peer announces `nav_lease`, announces `nav_lease_ctl`, and on a `no_lease` refusal re-sends `start` with a lease and then the operation once

#### Password protection (§36)

- **Breaking — back up first, then update the extension and the CLI together:** `config.json` keeps the Family key only inside an encrypted `vault` (no plain `seedB64`). Old plain-text data is discarded after a confirmation on the terminal (`familyId` / `seedB64`, invite / offer / answer ticket files, `door-token`, which is recreated); device id, display name, `settings.json`, and history stay. Copy `~/.config/bmxt/bmxt-cli-ui-settings/settings.json` first if you like
- `bmxt`, `bmxt setup`, `bmxt daemon -start`, and `sync -pair` ask for the password on the terminal (`/dev/tty`, no echo); never from arguments, environment variables, the door, or MCP. Without a terminal they refuse with guidance. `bmxt exec` / `bmxt mcp` are unchanged and use the unlocked resident
- `bmxt daemon -start` hands the unlocked keys to the daemon once over its stdin pipe. **Login autostart does not unlock**: an autostarted daemon stays locked and exits with guidance — run `bmxt daemon -start` in a terminal
- Invites are `bmxt-inv2.…` (password-encrypted); `bmxt1.…` is refused. Envelopes carry a key generation (`keyGen`) checked before decryption, with update / re-join guidance on a mismatch

#### Approval for MCP and `bmxt exec` changes (§35)

- **Breaking (update the extension together):** `bmxt mcp --allow-mutations` is removed (accepted and ignored with a notice). All MCP tools are always listed; mutating tools and `bmxt_run` take an optional `reason` and their changes are held on the receiving browser until a person approves there
- The door (`bmxt mcp`, `bmxt exec`) refuses lines that change the CLI itself (`setting -set`, `sync -setname`, …); run them in the REPL. Policy echo is `read_only` / `peer_only`; an older resident is refused with a restart hint
- Hub RPC methods are a closed table; unknown methods are refused
- The bus refuses mutations to peers without `security_grants`, waits up to 90 s for held requests, accepts replies only from the target peer, and prints guidance for denied / expired / not-allowed requests
- `sync -allow` / `sync -deny` are browser-only; the CLI prints where to run them

### 0.4.0

Paired extension: **0.96.6**

**Breaking change:** sealed envelopes are **v2 only** (header authenticated as AAD, `envelopeId` replay guard, expiry enforced). v1 peers are refused with update guidance — update the CLI and the extension together.

- Added `bmxt setup`: Anaconda-style hub/spoke TUI covering Family, connection host, browser extension, settings push, and optional autostart / Cursor MCP / answer file (`--answers`). Recommended on first use
- The browser joins through a time-limited static page on the door (`/setup`, 5-minute single-use claim token in the URL fragment) and a 6-digit code approved in the terminal (ECDH P-256 + HKDF)
- Settings push over WebRTC (`settings_apply`) **overwrites all browser UI settings** during a 10-minute setup session; background images are optional; older extensions are warned and skipped
- Warnings for an existing Family, a running daemon, customized settings on either side, and existing autostart / MCP entries
- Invite-code fallback when the setup page cannot be used (`f`; optional owner-only invite file with `w`); autostart can also be removed
- The wizard opens on a language screen (日本語 / English); the choice is saved as the CLI UI locale and can be changed from the hub. Answer files accept an optional `locale`
- `setup` can be typed in the REPL to run the wizard with the REPL's connection; Tab completes it, and `setup help` / `help` show its manual (shared bmxt-core command)
- Hub item **Add a browser**: join more browsers one by one (same page + 6-digit code) and choose per browser whether to push settings right after approval; the hub starts on it when a Family exists, and `a` on the final screen adds another browser
- REPL: Enter on a bare `setup` runs the wizard even while the completion menu shows `help` / `--answers`
- Fix: `help` in the REPL printed the raw key `help.builtInCommandUsages` instead of the built-in command usage list
- Invite ticket files written by `sync-setup` are now owner-only (0600)

### 0.3.6

Paired extension: **0.96.4**

**Breaking change:** HTTP callers that hit `/v1/exec`, `/v1/hub/rpc`, or `/v1/daemon/shutdown` directly (curl, scripts) stop working unless they send the local door token.

- Security fix for the localhost door (`127.0.0.1:17653`): previously any web page open in a browser could run BMXt commands via `/v1/exec` (CORS allowed every origin)
- CLI-only routes now require `Authorization: Bearer <token>` from `~/.config/bmxt/door-token` (created by the door owner, Unix 0600) and reject requests carrying `Origin`
- CORS is limited to extension origins (`chrome-extension://`, `moz-extension://`) on hello / handshake offer only; web page origins are refused
- All routes reject `Host` values other than `127.0.0.1:17653` / `localhost:17653` (DNS rebinding)
- `bmxt exec`, `bmxt mcp`, REPL attach, and `daemon -close` send the token automatically. An older `bmxt` client talking to a new resident gets 401 with update / restart guidance; a new client still works with an older resident
- `config.json` (Family seed) is now written owner-only (Unix 0600, config dir 0700); looser existing files are tightened on load
- No extension change required

### 0.3.5

Paired extension: **0.96.4**

- Added the MCP `tab_shot` tool (DOM schematic JPEG plus operable path inventory)
- Documented the agent confirmation loop (tab_shot → act → re-check), with `dom_list` when a fuller inventory is needed

### 0.3.4

- Unified command processing into core and closed the gap with the extension (nav / dom and others)
- Added multi-peer page close (close) support and improved the picker
- Added delay and infinite-scroll support to the dom command
- Implemented version display and extension ↔ CLI version compatibility checks
- Fixed peer data leakage in the CLI
- Labeled the connected hub type
- Hardened browser mesh reconnect recovery

### 0.3.3

- Clarify CLI ↔ daemon roles and behavior

### 0.3.2

- Clarify CLI ↔ daemon roles and behavior

### 0.3.1

- Added MCP stdio facade (`bmxt mcp`) with `bmxt_run` and typed tools
- Added connection-host daemon (`bmxt daemon -start` / `-close`)
- Made daemon stop OS-neutral (`POST /v1/daemon/shutdown`, including Windows)
- Added process inventory `bmxt system -list` / `-close <pid>`

### 0.3.0

- Added MCP stdio facade (`bmxt mcp`) with `bmxt_run` and typed tools
- Added connection-host daemon (`bmxt daemon -start` / `-close`)
- Made daemon stop OS-neutral (`POST /v1/daemon/shutdown`, including Windows)
- Added process inventory `bmxt system -list` / `-close <pid>`

### 0.2.0

- Added MCP stdio facade (`bmxt mcp`) with `bmxt_run` and typed tools
- Added connection-host daemon (`bmxt daemon -start` / `-close` / `-list`)
- Made daemon stop OS-neutral (`POST /v1/daemon/shutdown`, including Windows)

### 0.1.0

- Initial public BMXtCLI release tag
