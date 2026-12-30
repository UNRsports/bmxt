# CLI peer ↔ Extension contract (todo §10 / §13 / §14)

SoT for the terminal BMXt peer. Initial version does **not** break wire fields.

## Transport

| Item | Value |
|------|--------|
| Path | WebRTC DataChannel, ordered, label `bmxt-sync` |
| ICE | Host candidates only (`iceServers: []`) on local path |
| Signaling | **Primary (todo §11):** CLI loopback HTTP listener `http://127.0.0.1:17653` (Family-authenticated hello + `bmxt-rtc1.` offer/answer). **Fallback:** copy-paste / file tickets (unchanged) |
| Door bind | `127.0.0.1` only · port **17653** · `GET /v1/hello` · `POST /v1/handshake/offer` · `POST /v1/exec` · `POST /v1/hub/rpc` (controller attach) · `POST /v1/daemon/shutdown` (daemon owner only; 404 otherwise). Access rules: **Door security** below. |
| Door owner (todo §21) | Preferred: **`bmxt daemon -start`** (background hub + door; pid under config dir `daemon.pid`). Legacy: `bmxt` / `bmxt repl` may still bind when no daemon pid is alive. Only **one** process may own the door. |
| REPL attach (todo §21) | When daemon pid is alive, Interactive `bmxt` / `bmxt repl` **does not** create a local WebRTC hub. It acts as a **controller front**: local Interactive TUI / `| picker` / pickers, with peer I/O via loopback **`POST /v1/hub/rpc`** against the daemon hub. Manual `sync -offer` / `-accept` / `-connect` on that REPL are refused (handshake owned by daemon). `quit` / `exit` does **not** stop the daemon or browser tunnels. REPL is **not** a WebRTC client of the door. `bmxt exec` / `bmxt mcp` stay on **`POST /v1/exec`** (NonInteractive). |
| Daemon stop (OS-neutral) | **`POST http://127.0.0.1:17653/v1/daemon/shutdown`** — enabled only on `bmxt daemon run` (404 if REPL owns the door). `bmxt daemon -close` calls this first; if the process stays up, force-kill fallback (Unix `kill -KILL` / Windows `TerminateProcess`). |
| Daemon manage | `bmxt daemon -start` / `-close` only (lifecycle of the connection host). |
| System inventory | `bmxt system -list` — pid-file daemon + door up/down, then **local `bmxt` processes** (argv0 basename `bmxt` / `bmxt.exe`; roles `daemon` / `mcp` / `exec` / `repl` / `daemon-ctl` / `system-ctl` / …). Pid-file match marked `[daemon.pid]`. `bmxt system -close <pid>` stops a listed BMXt process only (daemon → HTTP shutdown first; others → TERM then force-kill). |
| Peer host (extension) | BMXt prompt window only |
| Native messaging | Forbidden |

## CLI ↔ daemon roles (todo §21)

Process separation: **one connection host** keeps Family WebRTC + the door; **fronts** talk to that host without owning tunnels.

| Role | Command(s) | Owns door `:17653`? | Owns WebRTC hub? | How it reaches peers |
|------|------------|---------------------|------------------|----------------------|
| **Daemon (preferred host)** | `bmxt daemon -start` → child `daemon run` | **Yes** | **Yes** | Extensions dial hello + handshake; hub holds DataChannels |
| **REPL controller** | `bmxt` / `bmxt repl` while daemon pid alive | **No** | **No** (proxy) | Interactive UI locally; peer I/O via **`POST /v1/hub/rpc`** |
| **Legacy REPL host** | `bmxt` / `bmxt repl` when **no** daemon pid | **Yes** (if Family joined) | **Yes** | Same as historical collocated server |
| **Oneshot / MCP** | `bmxt exec` · `bmxt mcp` | **No** | **No** | **`POST /v1/exec`** only (NonInteractive; no `| picker`) |

**Invariants**

1. At most **one** door owner. Daemon pid alive ⇒ REPL must not bind and must not create a competing hub.
2. Extension auto-reconnect targets whoever owns the door (daemon or legacy REPL) — wire unchanged.
3. **Extension door retry (Family joined):** While a BMXt **prompt window** is open, Family membership is present, **`setting sync` is on**, and **`setting sync-auto-reconnect` is on**, the extension **keeps retrying** localhost door hello/handshake for the lifetime of that window — including **after a prior successful link** and after daemon `-close` / restart / door downtime. Interval = `cli-door-retry-ms`. Already-`connected` → no-op; no Family / impostor hello → skip that tick (still keep looping when auto-reconnect is on). Closing the prompt window ends the loop. (SW-only peer host without a prompt is out of scope.)
4. **`setting` sync gates (extension + CLI):**
   - Keys: `setting -set sync on|off` · `setting -set sync-auto-reconnect on|off` (defaults **on** / **on**; missing fields normalize to on).
   - **Grammar stays:** all `sync -*` first/second tokens remain completable and runnable as commands (not removed when sync is off).
   - **`sync off` wins:** any `sync -*` that would perform Family/door/mesh work (e.g. `-setup` / `-pair` / `-offer` / `-answer` / `-accept` / `-connect` / `-ping` / `-members` / `-status` mutating paths as applicable) **must not proceed**. Emit a clear EN+JA guidance msg (stderr / terminal log) that sync is currently **OFF** and the user must `setting -set sync on` to use it — then exit **misuse (2)** or equivalent non-success without side effects.
   - **Live apply:** turning `sync` **off** must **immediately tear down** that host’s live peer sessions (extension: all RTC peers; CLI/daemon hub: `disconnect_all_peers` without stopping the door). Mesh / door auto-reconnect stay gated until `sync` is on again.
   - **`sync-auto-reconnect off`:** disables background door retry only; manual `sync -*` still subject to the `sync` master switch above.
   - Stores remain **per host** (extension `bmxt_ui_settings_v1` vs CLI `bmxt-cli-ui-settings`); values are not auto-mirrored across hosts.
5. REPL `quit` / `exit` while attached tears down **only** the controller process; daemon peers stay up.
6. Top-level clap is **host modes** (`exec` / `mcp` / `daemon` / `system` / …). BMXt grammar (`tab` / `sync` / …) runs inside REPL, or via `bmxt exec -- '<line>'` / MCP — not as bare `bmxt tab …`.
7. Separated future tunnels stay on the **host** (daemon); fronts keep borrowing via IPC (`/v1/exec` / `/v1/hub/rpc`), not by becoming extra WebRTC peers of the door.

## Family crypto (`family-crypto.ts`)

| Item | Value |
|------|--------|
| Seed | 32 bytes, base64url (no padding) |
| HKDF | SHA-256, salt empty, info UTF-8 `bmxt-family/g<keyGen>/sync` (todo §36; generation 2 today) |
| Cipher | AES-256-GCM, IV 12 bytes, ciphertext\|\|tag in `ciphertextB64` |
| Envelope | `SyncSealedEnvelope` version **`2`** (todo §33.1). Version `1` is **rejected** (no backward compatibility; EN+JA upgrade guidance) |
| Envelope id | `envelopeId` — 16 random bytes, base64url. Receivers keep a replay guard (seen ids until `expiresAt`); a second use is rejected |
| Key generation | Plain header `keyGen` (missing = `1`). Read **before** decryption: older → refuse with discard / re-join guidance; newer → refuse with update guidance (todo §36, [BMXT-WIRE/2 §10](../../docs/spec/bmxt-wire.md)) |
| AAD | UTF-8 `bmxt-env-v2\ng{keyGen}\n{envelopeId}\n{familyId}\n{fromDeviceId}\n{toDeviceId}\n{kind}\n{createdAt}\n{expiresAt}` — every header field is authenticated |
| Expiry | `expiresAt` enforced on unseal; TTL must be `0 < ttl ≤ 24h` |
| Handshake prefix | `bmxt-rtc1.` + base64url(UTF-8 JSON envelope) |
| Invite prefix | `bmxt-inv2.` + base64url(JSON `{ v: 2, keyGen, kdf, nonce, ct }`), encrypted with the issuer's password-derived `invite` key (Argon2id → AES-256-GCM; layout in BMXT-WIRE/2 §10). Legacy `bmxt1.` is refused with guidance |
| At rest (todo §36) | The seed is never stored in plain text. CLI: `config.json` `vault` `{ v, keyGen, familyId, kdf, nonce, ct }`; extension: `bmxt_security_vault_v1` (local) + unlocked keys in `bmxt_security_unlocked_v1` (`chrome.storage.session`). Password entry: extension prompt secret field (`password -…` / `sync -setup` dialogues, todo §37) / CLI `/dev/tty` only |

## Bus

- **Normative wire spec: [BMXT-WIRE/2](../../docs/spec/bmxt-wire.md)** (JA: [docs/ja/spec/bmxt-wire.md](../../docs/ja/spec/bmxt-wire.md)). Frame rules, RPC / idempotency / disconnect norms, negotiation, and remote nav live there; this section only lists CLI-specific usage.
- Message body: UTF-8 JSON `SyncBusCommand` — schema SoT `shared/manifest/bmxt-sync-wire.json` (generated TS `shared/lib/features/sync/wire/wire.gen.ts`, Rust `shared/crates/bmxt-sync-wire/src/generated/wire.rs`).
- Soft size / timeouts: align with `remote-query-limits` / search wire soft cap.
- Inbound max (all hosts): 200_000 UTF-16 code units per DataChannel text message (`INBOUND_MESSAGE_MAX_CHARS`). Unknown `type` → log + ignore; `from` must equal the DataChannel peer.
- Bookmark / history (todo **§16**): CLI has no local browser inventory. Bare `bookmark -list` / `history -list` fan out via existing **`search_query`** (flat). `bookmark -send --open|--save|--both` uses **`open_tabs`** / **`bookmarks_import`**. Peer BM mutate uses **`bookmarks_ops`** (create / create_folder / folder_add / remove / move). Peer history delete is **out of scope**. Folder/date tree TUI and dedicated `bookmarks_list` RPC are **§16.7** (later).
- **`--device` source pick:** `--device <id>` oneshot lists that peer. Bare `--device` (no id) is a valid plan; plain run → exit **2**; Interactive `| picker` → numbered connected-peer pick, then the existing URL/tab picker. Same for `tab` / `bookmark` / `history` / `search -list`.
- **§17 / §28 RPC + shared `dom -list`:** `probe_capabilities` / `dom_list` / `nav_control` (+ results). CLI does **not** paint page overlays; Interactive `nav -enter` drives the peer overlay via `nav_control`. **Shared bmxt-core grammar** (extension + CLI): `dom -list [--device <id> --tab <n>] [--document|--viewport] [--scroll-scan …]` → `HostEffect::DomList` (empty `device_id` = local on extension; CLI requires `--device`+`--tab`). Optional **`--scroll-scan`** (peer/local scrolls by `--scroll-step-vh`, re-captures until capture fingerprint is stable `--scroll-stable` times, capped by `--scroll-max`) for lazy-load observe — `dom` owns inventory; `nav` stays path-only operate. Interactive **CLI-only** `dom -wizard` picks peer/tab/flavor then **assembles** the same typed line and re-enters `run_line` (no direct RPC).
- **§32 `tab -shot` / MCP DOM view-map:** `tab_capture` / `tab_capture_chunk` / `tab_capture_result` (+ optional `inventory` field; compat feature `tab_capture`). Grammar `tab -shot --device <id> --tab <n> [--quality <0-100>]` (default quality **60**) → `HostEffect::TabShot` → activate + in-page DOM schematic JPEG via `executeScript` (**no** `captureVisibleTab`; CDP unused). CLI requires `--device`+`--tab`. stdout: `tab-shot: ok source=dom-view-map …` meta + `tab-shot-target:` lines (path/kind/href/label/box) + `tab-shot-data:<base64>`. MCP typed tool **`tab_shot`** promotes data to **image ContentBlock** and keeps target lines as text (generic `bmxt_run` truncates the data line). Agent loop: `tab_shot` → `nav` with target paths → optional re-shot (`dom_list` when fuller inventory / scroll_scan needed).
- **§18 pickers:** Interactive selection UIs live under `hosts/cli/src/picker/` (ratatui; mirrors extension `features/picker/` as an independent dir). `nav -enter` / `dom -wizard` use peer → tab one-shot pickers (Enter confirms and closes). `tab -list | picker` keeps live activate-and-stay-open.
- **CLI `nav -enter` keys:** Arrow → `nav_control` `move` with **pixel freeMove** (24px; Alt+arrow = 72px). Do **not** rely on Shift+arrow (many terminals steal it for scrollback). Enter → `click`. Do **not** send arrows as `key`/`forwardKey`. Do **not** `tabs.update({active})` / `windows.update({focused})` on the peer — TTY keeps focus.
- **§19 / §23 / §24 command-base:** CLI effects must go through `run_line` / `DispatchBundle` (same as extension). Pickers only **assemble** typed lines — no direct `tabs_ops` / `open_tabs` / `chrome.*` from picker Enter (Alt preview / FSA chooser remain out of scope). Tab picker → `tab -activate … --device` [`--focus`]. URL picker (`bookmark`/`history`/`search`) → `tab -send <dest> <url…>`. Window focus → `window -focus <id> [--device]`. Blank tab → `tab -new [--window] [--device]`. Bookmark folder+items → `bookmark -folder-add …`. Remote group / new-window → `group *` / `new-window` with `--device` (peer `tabs_ops`: `focus_window` / `create_tab` / `group_*` / `new_window`).
- **§25 nav／dom command-base:** `dom -list` acquires element **paths**. Discrete nav is path-only IR: `nav -click|-move|-type --tab <id> --path <dotted> [--device <id>]` (`-type` needs `--text`). **Coordinates are never command tokens** — resolved live in the handler (or picker hit-test UI only). NonInteractive／MCP: oneshot discrete nav only; `nav -enter` key loop stays Interactive-only. Peer path ops ride `nav_control` (`click_path` / `move_path` / `type_path`); peer resolves path → element → action locally.
- **§20 candidate menu:** Interactive command-entry assistance uses a **main-screen** selectable list (not bash `CompletionType::List`, not alternate-screen). **One base `BMXt>` line** always holds the typed command; the candidate list is an **independent overlay** on rows below (absolute cursor moves — never scroll-duplicated into a second `BMXt>`). **Tab** opens the menu explicitly (empty line → all first tokens via `all_completion_tokens`, same as extension `emptyFirstPrefixShowsAll`). **CLI-only:** a **non-empty partial token at EOL** with matches also auto-opens (e.g. `nav en` → `-enter`); empty typed / blank line stay Tab-only. Exact sole complete tokens do not auto-open (Enter still runs). Enter on a candidate **rewrites the same base line** and may reopen the next tier (does not run). **Right** only moves the caret — never commits hint or menu (extension sync). Grey remainder hint is visual only while the menu is closed. Also: ↑↓/Tab cycle · Esc or ↑ at top dismisses until Tab · **substring** match from 1 char (prefix → option-body/pipe-name prefix → substring ranking; extension `candidateMatchRank` = core `candidate_match_rank`) · reverse-video on replace span. Domain pickers under `hosts/cli/src/picker/` stay alternate-screen modals. Extension prompt remains Tab-triggered (no typing auto-open).
- **Ctrl+R reverse-i-search:** Same contract as the extension prompt. **Ctrl+R** enters `(reverse-i-search)'query': match` on the main-screen base row (history from `~/.config/bmxt/history`, newest-first, case-sensitive substring). Typing filters · **Ctrl+R** / **↓** older · **↑** newer · **Enter** accepts into the prompt without running · **Esc** restores the pre-search line. Candidate menu closes while isearch is active.
- **CLI `prompt-fire`:** Default **off** (`DEFAULT_PROMPT_FIRE = false`; missing `promptFire` in `settings.json` stays off). Toggle with **`setting -set prompt-fire on|off`** (persists immediately, same as extension; Tab completes the key and `on`/`off`). When **on**, typing/delete keystrokes spawn **text-cell particles** (yellow → dark grey, radial scatter from the caret) **on the CLI-managed band** (the `BMXt>` / isearch row and overlay rows below), including while the candidate menu or isearch is open. Terminal history above the prompt is left untouched (no full-screen FX canvas). Not the extension Canvas `prompt-effects` implementation.
- **Search wire:** Hits larger than a tiny set are always sent as ordered **`search_query_chunk`** frames (≈40 KiB target, peer cap 400). Soft-capped single `search_query_result` only for ≤50 hits. CLI accumulates until `eof` and shows Interactive ASCII progress (`chunk=i/n`). URL picker caps at 200 rows.
- **DOM wire:** Capture lines larger than a tiny set are sent as ordered **`dom_list_chunk`** frames (≈40 KiB target, line soft-clip). Soft-capped single `dom_list_result` only for ≤80 lines in one chunk. CLI / extension clients accumulate until `eof` (stream timeout ≈60–90s).
- **Tab capture wire:** DOM view-map JPEG base64 (+ optional `inventory` of `tab-shot-target:` lines) uses single **`tab_capture_result`** when under soft cap; otherwise ordered **`tab_capture_chunk`** (≈40 KiB target; `inventory` on seq 0 only). Clients concatenate `data` until `eof` (same stream timeout band as DOM).

## CLI device

| Item | Value |
|------|--------|
| `browser` kind on roster | treat as unknown / display-only; do not reject |
| Default display name | `terminal@<shortDeviceId>` |
| Config dir | `~/.config/bmxt/` |

## BMXt POSIX I/O (todo §13)

Shared meaning for the **extension terminal** and **CLI** (`bmxt` / `bmxt exec`). Described as POSIX-style **byte streams** (UTF-8, newline-separated by default); **delivery is a completion buffer** (arrays / one-shot sink). True incremental chunking is **out of scope** for §13/§14.

| Channel | Meaning |
|---------|---------|
| **stdout** | Command result lines only (listings, `ok`, status rows, success msgs) |
| **stderr** | Diagnostics only (usage, parse, unknown command, runtime errors) |
| **exit** | Numeric status after the buffer is complete |

| Exit | Meaning |
|------|---------|
| `0` | Success |
| `1` | Runtime / host failure |
| `2` | Misuse (usage, parse, bad args) |
| `127` | Unknown command |

### Rules

1. One grammar line → one `{ stdout[], stderr[], exit }` snapshot (compound/pipe reduce to a single overall exit).
2. Failure must not pollute stdout with usage/error text when channels are applied (stderr carries diagnostics).
3. Extension: `SegmentOutcome.stdout` / `.stderr` / `.exitStatus` are primary; `lines` is display projection; session log may encode stderr with the in-band prefix; `SessionPatch.appendLog.channel` must not drop the channel.
4. CLI: aggregate into `CommandIo` then sink — **Interactive** (REPL) flushes to process FDs; **NonInteractive** (`exec`) returns the buffer over IPC / client FDs. Infrastructure logs (`repl_log`, door bind warnings) must not mix into command stderr.
5. Non-interactive (`bmxt exec`): handshake **ask** / zenity / `| picker` / TUI pickers are **forbidden**; missing connection or unset delivery → stderr + non-zero exit (no hang).

Shared types: TS `command-output.ts` / `SegmentOutcome`; Rust `bmxt_core::CommandOutput`.

## Profile discipline when adding commands (todo §15)

Mandatory for new/changed commands and host paths. Not IEEE 1003.1 compliance — **BMXt Profile** only.

| # | Rule | Enforcement |
|---|------|-------------|
| 1 | Exit status uses **core constants only** (`EXIT_SUCCESS` / `FAILURE` / `MISUSE` / `NOT_FOUND` = 0/1/2/127) | unit + conformance |
| 2 | Success listings → **stdout**; usage / parse / unknown / runtime diagnostics → **stderr** | golden tests (exit-routed sinks) |
| 3 | Interactive UI (`\| picker`, TUI, handshake ask / zenity) only when **`InteractionMode::Interactive`** | NonInteractive / `exec` tests |
| 4 | CLI command results go through **`CommandIo`** — no direct `println!` / `eprintln!` on the adapter command path (infra logs allowlisted) | `pnpm run check:cli-command-io` |
| 5 | Pipes use **closed consumers** + **`bmxtRule`** only; unknown consumer → exit **2** | registry + conformance |

Skill: `.cursor/skills/bmxt-add-command` · checklist: `shared/manifest/templates/new-command.checklist.md`.

## `bmxt exec` IPC (todo §14)

| Item | Value |
|------|--------|
| Client | `bmxt exec -- '<line>'` (optional multiple argv after `--`; else one stdin line) |
| Resident | `bmxt` / `bmxt repl` with door listening (Family joined) |
| Transport | **HTTP on door** · `POST http://127.0.0.1:17653/v1/exec` · loopback only |
| Auth | **Local door token** (`Authorization: Bearer …`) — see **Door security**. No Family seal on exec body (local process → local process). Requests carrying `Origin` → 403. |
| Request | JSON `{ "line": "<BMXt grammar line>" }` · max 200_000 UTF-8 bytes |
| Response | JSON `{ "stdout": string[], "stderr": string[], "exitStatus": number }` · HTTP 200 even when `exitStatus ≠ 0` |
| Client FDs | Print `stdout` lines to OS stdout, `stderr` to OS stderr; process exit = `exitStatus` |
| Timeout | Client default **120s**; no hang if door down (immediate connection error → exit `1`) |
| Resident missing | Client stderr message + exit `1` |
| Mode | Resident runs `CliHostAdapter` in **NonInteractive** |

Out of scope for §14: UDS alternative, JSON result wrapper flags, stdin multi-line batch, true incremental chunk IPC.

## Door security

Loopback bind alone is **not** a trust boundary: any web page open in a browser, DNS-rebinding hosts, and other OS users can reach `127.0.0.1:17653`. The door therefore splits routes into two classes.

| Class | Routes | Who calls | Protection |
|-------|--------|-----------|------------|
| Extension-facing | `GET /` · `GET /v1/hello` · `POST /v1/handshake/offer` | Extension (and e2e / CLI without `Origin`) | Family seal (hello body / sealed offer). CORS allows **only** `chrome-extension://…` and `moz-extension://…` origins (methods GET/POST/OPTIONS, header `Content-Type`). `Origin: http(s)://…` → **403**. No `Origin` or `Origin: null` passes to the Family check. |
| Setup (todo §33) | `GET /setup` · `GET /setup/app.js` · `GET /setup/app.css` · `POST /v1/setup/claim` · `POST /v1/setup/claim/{claimId}` | Browser navigation (page) · extension background (claim) | **404 unless a setup window is open** (`bmxt setup`). Page: static HTML/JS/CSS with CSP `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`. Claim API: extension `Origin` **required** (others → 403), body ≤ 4 KiB, see **Setup wizard** below. |
| CLI-only | `POST /v1/exec` · `POST /v1/hub/rpc` · `POST /v1/daemon/shutdown` | `bmxt exec` · `bmxt mcp` · attached REPL · `bmxt daemon -close` / `system -close` | **Local door token** required (`Authorization: Bearer <token>`; constant-time compare). Missing / wrong token → **401** + `WWW-Authenticate: Bearer` + EN/JA guidance in `{ "error" }`. Any `Origin` header → **403**. No CORS. |

All routes: `Host` must be `127.0.0.1:17653` or `localhost:17653` (case-insensitive); anything else (or missing) → **403** (DNS rebinding).

**Door token**

- File: `<config dir>/door-token` (Linux `~/.config/bmxt/door-token`) — 43-char base64url of 32 OS-random bytes.
- The **door owner** loads it after binding the port, or creates it when missing (`create_new`). Malformed content → door start fails (no silent regeneration).
- No expiry: the token never leaves the local file / loopback header. To rotate, delete the file and restart the door owner.
- Unix: config dir **0700**, token **0600** (looser modes are tightened on load). Windows: inherits the per-user `%APPDATA%` profile ACL (owner / SYSTEM / Administrators).
- Clients read the file per request. File absent → no header (an old door ignores it; a new door answers 401).
- Out of scope: a malicious process running as the **same OS user** (it can also read `config.json`).

`config.json` (Family seed only inside the encrypted `vault`, todo §36) follows the same file policy: atomic write via an owner-only temp file + rename; existing looser files are tightened to 0600 on load.

**Compatibility:** old CLI → new door = 401 with upgrade / restart guidance. New CLI → old door = works (extra header ignored). Direct HTTP callers of `/v1/exec` etc. must now send the token (**breaking**). The extension is unchanged (it only uses hello / offer).

## Setup wizard (`bmxt setup`, todo §33)

Rust TUI (Anaconda-style hub / spokes) that installs the whole stack: Family, connection host, browser extension join, UI settings push, optional autostart / Cursor MCP / answer file.

**Claim flow (static page, option A)**

1. `bmxt setup` (door owner, or a resident via hub rpc `setup_begin`) issues a **claim token** (32 random bytes, base64url) valid **5 minutes**, kept in memory only as a SHA-256 digest (constant-time compare). URL: `http://127.0.0.1:17653/setup#c=<token>` (fragment — never sent over HTTP).
2. The static content script `bmxt-setup` (matches `http://127.0.0.1:17653/setup*`, `http://localhost:17653/setup*`, top frame only) reads the fragment, removes it with `history.replaceState`, and hands it to the background over the named port `bmxt-cli-setup-v1`. Background accepts the port only from its own extension id on a door setup URL. The page only reflects state via `data-bmxt-*` attributes and `textContent`.
3. Background `POST /v1/setup/claim` `{ claimToken, extPublicB64, extVersion, features, browser, deviceId, settingsCustomized }` → `{ claimId, daemonPublicB64 }`. A second claim with the same token **aborts** the setup (`duplicate_claim`).
4. Both sides run ECDH P-256 (raw uncompressed points). Transcript = SHA-256(`bmxt-setup-claim-v1` ‖ 0x00 ‖ tokenDigest ‖ extPub ‖ daemonPub). HKDF-SHA256(salt = transcript, ikm = ECDH x) → info `bmxt-setup-sas-v1` 4 bytes → **6-digit SAS** (`u32 BE % 1e6`), info `bmxt-setup-key-v1` → 32-byte AES key.
5. The page and the terminal show the SAS; the user approves **in the terminal** (`y` / `n`).
6. Background polls `POST /v1/setup/claim/{claimId}` (empty body; POST because Chrome omits `Origin` on extension GETs to host-permitted origins) (pending → **202** `{ "pending": true }`). Result is AES-256-GCM with AAD `bmxt-setup-result-v1\n{claimId}`, delivered **once**: `{ v, keyGen, familyId, seedB64, fromDeviceId, fromDisplayName, setupSessionId, sessionExpiresAtMs, cliVersion, features }` (`keyGen` missing = 1; the extension refuses another generation with `key_generation`).
7. Extension seals the Family into its **unlocked** vault (todo §36: the background checks the vault before step 3 and reports `vault_locked` to the page without claiming when it is locked or unset), turns `sync` / `syncAutoReconnect` on, and stores the setup session (`chrome.storage.session`, **10 minutes**). The prompt window opens **only** when the user presses the page button (trusted click).

Refusals: no setup → 404 · expired → 410 · bad origin / token → 403 · conflict → 409 · rejected by user → 403 `rejected`.

**Settings push (exception to invariant 4 — per-host stores)**

- Only during an open setup session, and single-use. Bus `settings_apply { setupSessionId, transferId, seq, total, data }` → `settings_apply_result { ok, applied, detail }`. Chunks ≤ 120 000 chars, ≤ 100 chunks, sent sequentially; the last chunk must report `applied`.
- Transfer document v1: `{ v: 1, settingsJson, files: [{ name, dataB64 }] }` — `settingsJson` is a `SettingsFileV2` export; `files` holds optional background images (plain names, ≤ 2, ≤ 4 MB each).
- The extension auto-accepts (no prompt), keeps the previous settings in `bmxt_ui_settings_pre_setup_backup_v1` (`{ savedAt, fromDeviceId, storageMode, settings }`), replaces UI settings, then clears the session. `setting -restore-setup` restores that backup and deletes it.
- Internal `chrome.storage` is canonical. The extension writes the internal copy first, then mirrors to FSA or CLI bridge when those modes are on. A mirror failure keeps the current storage mode and reports `detail: disk_mirror_write_failed`. Older extensions may still report `external_write_failed_switched_internal`. While a setup session is open the prompt window treats `sync` / `syncAutoReconnect` as on, so an external bundle that says off cannot block the push.
- Required extension features: `setup_session`, `settings_apply`. Older extensions → the CLI warns and **skips** the push.

**Storage bridge (todo §41, feature `storage_bridge`)**

After Family DataChannel is up, a browser MAY ask the **localhost CLI** (door hello `deviceId`) to write/read/list files under `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/`. Chrome / Brave / Firefox use separate subdirectories. The CLI jail accepts only `settings.json`, known background image names, `snapshots/index.json`, `snapshots/<safe>.md`, `snapshots/cache/<safe>.md`, and `snapshots/rules/<id>.json`. `..`, absolute paths, and unknown names are rejected. Writes use a temp file + rename. Empty completed put of a non-`settings.json` path deletes that file. Snapshot file format, naming, and size caps follow `docs/spec/bmxt-snapshot.md` (BMXT-SNAPSHOT/1): `snapshots/<safe>.md` ≤ 2,100,000 bytes, `snapshots/cache/<safe>.md` ≤ 1,600,000 bytes, `snapshots/index.json` ≤ 600,000 bytes, `snapshots/rules/<id>.json` ≤ 8,192 bytes.

Current browsers transfer bridge files and open-cache copies with `file_transfer_*` (feature `file_transfer`, todo §51, `docs/spec/bmxt-wire.md` §8). The legacy messages below stay accepted for older browsers. Messages: `storage_bridge_put` / `_put_result`, `storage_bridge_get` / `_get_result` / `_get_chunk`, `storage_bridge_list` / `_list_result`. Chunks reuse `SETTINGS_APPLY_CHUNK_BYTES` and max 100 chunks. Browser RPCs that need a page still fail with `cli has no browser host`. `storage_bridge_*` is accepted for the jailed bundle. Inbound `search_query` searches CLI-managed snapshot Markdown directly under `bridge/<browser>/bmxt-ui-settings/snapshots/` and skips `snapshots/cache/` and `snapshots/rules/`, returning `search_query_result` / `search_query_chunk`; scopes that need a browser return `ok: true` with no hits. Policy class of `storage_bridge_*` is `setup` so the extension gate does not hold them. `search_query` stays `read`. Browsers refuse inbound `storage_bridge_*` with `cli_only`. The CLI has no approval picker; inbound bridge requests are accepted when Family-authenticated, `from == via`, `browser` matches remembered `peer_announce.browser`, path jail, and size caps. Internal `chrome.storage` stays canonical. Local extension search reads this browser's bridge snapshots through `storage_bridge` when the CLI is connected. Snapshot `search_query` hits MAY include optional `path` and `store` so the receiver can show where the file lives. Disk is otherwise read back on `setting -reload`.

**Snapshot file open (feature `snapshot_file_open`)**

`snapshot --open-file` on the extension host asks the localhost CLI to open the Markdown. Messages: `snapshot_file_stage` / `_stage_result` (chunked write into `~/.config/bmxt/open-cache/<browser>/snapshots/<fileName>`), `snapshot_file_open` / `_open_result` (`store` `internal` opens that cache file; `store` `bridge` opens an existing jailed snapshot Markdown under `bridge/<browser>/`, including another browser). Policy class is `setup`. Browsers refuse inbound with `cli_only`. The CLI accepts Family-authenticated requests when `from == via`, `browser` matches `peer_announce.browser`, the path jail holds, and size caps hold, then runs `xdg-open`. Open-cache copies are not written into the official bridge snapshot folder. Senders check the feature; missing CLI / missing feature is explained on the prompt. Adding these types does not bump `wireProtocol`. The size cap is the BMXT-SNAPSHOT/1 file limit (2,100,000 bytes).

**Remote snapshot (feature `snapshot_remote`)**

`snapshot_query` / `_result` / `_chunk` (policy class `read`) read watch state, rules, snapshot bodies, selector candidates, and rule previews. `snapshot_ops` / `_result` (policy class `mutate`) save, watch, unwatch, and set or delete rules; `rule_delete` is destructive. The receiving browser maps `op` to a local effect through `bmxt_core::snapshot_remote` and runs it there. The CLI refuses inbound snapshot requests with `cli has no browser host`. Hub rpc: `snapshot_query_on` (Read), `snapshot_ops_on` (PeerMutate). Senders check the feature. Adding these types does not bump `wireProtocol`.

**Hub rpc (door owner)**: `setup_begin` · `setup_status` · `setup_approve { accept }` · `setup_push_settings { remote, includeImages }` · `setup_cancel`.

**Fallback (no setup page)**: the browser spoke key `f` shows the Family invite (`bmxt-inv2.…`; the browser then asks for the password with `password -join`) for `sync -pair <code>` in the BMXt prompt, and `w` writes an invite ticket (`bmxt-<stamp>-invite.json`, owner-only 0600, created new without changing the folder mode). The wizard treats the first peer that connects after the fallback opened as the joined browser. No setup session exists on this path, so the settings push is skipped.

**Answer file** (`bmxt setup --answers <file>`, default save path `~/.config/bmxt/setup-answers.json`): `{ "version": 1, "pushSettings", "includeBackgroundImage", "autostart", "removeAutostart", "mcpCursor", "openBrowser", "locale" }` (`locale` optional, `"ja"` or `"en"`; unknown fields rejected, `autostart` and `removeAutostart` are exclusive, ≤ 16 KiB, no secrets). SAS approval is **never** skipped. With an answer file the language screen is skipped.

**Language**: the wizard opens on a language screen (ja / en). The choice switches the TUI at once and is saved as the CLI `settings.json` `locale`, so the settings push carries it to the browser. The hub keeps a **Language** item for changing it later.

**Add a browser**: hub item that joins more browsers one at a time with the same claim protocol (`setup_begin` again → new 5-minute token; the previous claim is replaced). After approval the wizard asks per browser whether to push settings (`setup_push_settings { remote: <that device id> }`, waits for its prompt window first); old extensions finish without a push. Only one claim exists at a time, so the item is disabled while the first browser is approved but still waiting for Begin's push. The hub cursor starts on this item when the CLI already has a Family; `a` on the final screen opens it too. No daemon change.

**REPL entry**: `setup` / `setup --answers <file>` typed in `bmxt repl` runs the same wizard with the REPL's connection host (attached daemon, the REPL's own door + hub, or another resident door). A REPL without a Family creates one and starts its hub first. The REPL reinstalls its log printer after the wizard exits.

**Optional spokes**: autostart — leave unchanged / register / remove (remove is offered only when an entry exists; it does not stop a running daemon) — (systemd user unit `bmxt-daemon.service` / launchd `com.bmxt.daemon` / `HKCU\…\Run\BMXt`, all running `bmxt daemon run`) · Cursor MCP (`~/.cursor/mcp.json` merge of `mcpServers.bmxt`, backup `mcp.json.bmxt-backup`). External programs are fixed executables with separate arguments (no shell).

## MCP stdio facade (`bmxt mcp`)

Facade over the same `/v1/exec` IPC. Does **not** add a second command registry; tools assemble BMXt grammar lines (or pass `bmxt_run.line`) and POST to the resident door.

| Item | Value |
|------|--------|
| Client | `bmxt mcp` — MCP **stdio** server (JSON-RPC on stdin/stdout; logs on stderr only) |
| SDK | Official Rust `rmcp` (server + transport-io) |
| Resident | Same as §14 — one `bmxt` / `bmxt repl` with door listening |
| Auth / bind | Same as §14 — local door token via `exec_client` (see **Door security**) |
| Mode | NonInteractive (same refusals as `bmxt exec`) |
| Exec policy | Read tools send `"readOnly": true` (adapter refuses any manifest `access: write` effect / UI action and every non-`picker` pipe consumer before applying anything — stderr `readOnlyRefused`, exit 1). `bmxt_run` and the four mutating tools send `false` plus an optional `"reason"` (≤ 300 chars, control/bidi-free; else 400 `security.exec.invalidReason`). From the door, any write whose `scope` is `local` (or unset — fail closed) is refused (`security.exec.localRefused`); peer-scope writes are forwarded and **held on the receiving browser** until a person approves there (§35, wire `hold_notice` / `policyClass`), unless the prompt session grant below covers them. Response echoes `"policy": "read_only" \| "peer_only"` (never `"full"`); a resident whose echo does not match is detected by a `help` probe before the first real line and refused (`residentNoReadOnly`). `bmxt exec` uses the same door rules. `--allow-mutations` is removed (accepted, ignored with `security.mcp.allowMutationsIgnored`) |
| Prompt session grant (§49) | One-shot approval stays the default. When approving a hold from a non-browser sender (the CLI is `unknown` to the gate), the person may choose `2` / `prompt_session` in the receiver's approval picker after the confirmation code. Later non-destructive mutations from that peer then run unheld, from every route through the resident (REPL, `bmxt exec`, `bmxt mcp`, door HTTP, hub RPC), until that prompt window closes or reloads, the peer disconnects, `password -lock`, or a manual revoke. Destructive ops (wire §9.1) are always held and approved once. Held in window memory only; no wire message, command, door call or MCP tool can create it. The window shows a red frame and logs every decision. Server `instructions` describe this and keep the no-retry rule after a denial |
| `setting -log-export` (§49) | UiAction `setting_log_export` (`write` / `local`): saves the log of a browser prompt window. The door refuses it; the REPL answers with guidance and exit 2 |
| Tool annotations | Every tool declares `readOnlyHint` (+ `destructiveHint` / `idempotentHint` / `openWorldHint` where relevant). All tools are always listed; `bmxt_run` and the mutating tools report `readOnlyHint: false` |
| Hub RPC | Closed method table (`security/hub_rpc_policy.rs`): Read / PeerData / PeerMutate / ControllerLocal; unknown methods are refused (`security.hubRpc.unknownMethod`). PeerMutate takes the same `reason` and is held on the receiver. ControllerLocal (`disconnect_all_peers`, `drop_peer`, `setup_*`) stays callable with the door token (residual: the door cannot tell the attached REPL from an agent) |
| CLI bus (layer 1) | Mutations to peers without the `security_grants` feature are refused locally (update hint). Held requests wait up to 90 s (receiver hold TTL 60 s); replies and `hold_notice` are accepted only from the target peer. §35 detail tokens (`hold_denied`, `hold_expired`, `peer_grant_denied:dom\|capture`, …) become guidance text |
| Untrusted data fence | Command stdout (and `tab_shot` meta) is wrapped in `<<<BMXT_UNTRUSTED_PAGE_DATA nonce=N>>> … <<<END_BMXT_UNTRUSTED_PAGE_DATA nonce=N>>>`, N = 128-bit OS random hex per call; server `instructions` tell the model to treat it as data only |
| Tool errors | Door unreachable → MCP tool `isError` + resident-missing text. Grammar `exitStatus ≠ 0` → MCP tool `isError` with `exitStatus` / stdout / stderr in the text body |
| Escape hatch | `bmxt_run` `{ "line": "<grammar>" }` — pipes, compounds, whitespace-heavy args |
| Typed tools | Assemble closed grammar only (e.g. `tab_list`, `tab_shot`, `sync_status`, `tab_send`, `open_url`, …). Tokens with whitespace/`\|` are rejected; use `bmxt_run` |
| `tab_shot` | Special result mapping: stdout `tab-shot-data:` → MCP **image** ContentBlock + meta text (not text-only `map_exec_result`) |
| Soft agent guidance | Server `instructions` + tool descriptions: visual loop `tab_shot` → `dom_list` → `nav`; do **not** open Google SERP URLs via `open_url` / `tab_send` / bare `bmxt_run`; use homepage (if needed) → `dom_list` → `nav -type` → `nav -click` (guidance only; not server-enforced) |
| Out of scope | Streamable HTTP MCP on the door (optional later); Interactive UI; embedding MCP inside the extension; second resident / dual door bind |

Cursor / Claude Desktop style config:

```json
{
  "mcpServers": {
    "bmxt": {
      "command": "/path/to/bmxt",
      "args": ["mcp"]
    }
  }
}
```

## CLI ↔ extension compat (§29)

Product semver tracks diverge by design (CLI `cli-v*` vs extension store). Compatibility is **not** product-semver equality.

| Axis | Rule |
|------|------|
| **A. `wireProtocol`** | Integer; must match. Bump only on breaking `SyncBusCommand` semantics |
| **C. `features`** | Closed string vocabulary generated for both TS and Rust from `shared/manifest/bmxt-sync-wire.json`. Missing expected tokens → warn |
| **D. `capabilities`** | Runtime vocabulary (e.g. `translator:ja-en`, `nav_remote_accept`) on `peer_announce`; may change mid-session (BMXT-WIRE/2 §5) |
| Product version | Advertised for diagnostics only (`cliVersion` / `productVersion`) |

**Exchange**

1. Door `GET /v1/hello` sealed body — **additive** fields `wireProtocol`, `cliVersion`, `features` (hello schema `v` stays `1`; legacy CLI omitting fields remains connectable)
2. Bus `peer_announce` — symmetric advert after DataChannel open (clipboard handshake path included)

**Mismatch policy:** **warn only** — handshake / DataChannel **continue**. Surface on connect logs, `sync -status`, `aboutbmxt -system`. Command refusal is out of scope for §29.

**Intentional NG tests:** pure `evaluateCompat` / `evaluate_compat` with fixture adverts (wire `999`, missing feature, legacy omit, unknown token ignore, matching OK). Multi-version binary E2E is out of scope.

## Fixtures

Committed under `_context/cli-peer/fixtures/` and mirrored for Rust tests under `shared/crates/bmxt-family/tests/fixtures/`.

- `ping.json` / `ack.json` — bus samples
- `sealed-handshake.json` — seed + envelope + expected plain (generated by `scripts/cli-peer/gen-family-fixtures.mjs`)
- `setup-claim-vector.json` — cross-language claim vector (token digest, transcript, SAS, result key)

Regenerate sealed fixture:

```bash
node scripts/cli-peer/gen-family-fixtures.mjs
```
