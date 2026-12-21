# sync

<a id="sync"></a>

### `sync` (Family local sync · same PC · command bus)

**Since 0.9.0.**

**Goal:** Give each browser profile a unique **device id**, join a **Family** (a shared Family key, stored only encrypted under your BMXt password — see **[Password protection](#sync-password)**; BMXt never uploads it), then run a low-latency **WebRTC DataChannel command bus** between peers (same PC today).

| Stage | Scope | Transport |
|-------|--------|-----------|
| **6a** | Same PC · Chrome ↔ Firefox | Family invite (`sync -pair` / `-setup`) + roster in `chrome.storage.local` |
| **6b** | Same LAN · Family members | Manual / QR discovery; direct connect preferred (future) |
| **6c** | Same PC (protocol can extend later) | **Copy-paste / file handshake** (`bmxt-rtc1.`) + **WebRTC DataChannel** (host ICE only); sleep → in-memory queue only |
| **§11 (CLI localhost listener)** | Same PC · CLI running | **Localhost HTTP listener** `http://127.0.0.1:17653/` (loopback only, Family-authenticated hello + offer/answer). Extension auto-retries when the BMXt prompt opens. Clipboard / file stay full fallbacks. |

**Current capability after connect:** `sync -ping` on the peer; cross-browser **`tab -list` / `search -list`** (and **`bookmark -list` / `history -list`** via the same search scopes) with `--device <id>` / `--peers` (DataChannel RPC); send URLs with `tab -send` / `tab -list | tab -send <deviceId>` (group titles preserved) and optional **`--close`**; send bookmarks with **`bookmark -send <deviceId> [--open|--save|--both]`** (open tabs and/or **`bookmarks_import`** on the peer); peer bookmark mutate via **`bookmarks_ops`** (create / create_folder / remove / move — extension + CLI); tab picker **`:move`** to a **remote window/tab/group row** copies to that peer (default; **`move --close`** for copy-then-close); **`tab -list --peers | picker`** can also **move / close / Enter-activate / reload** remote rows over **`tabs_ops`** within the same peer (group create / new-window on remote rows are still local-only). The **Terminal CLI peer** can list from one browser and open/send to another with **independent source / destination** picks, and can remote-drive peer **`nav`** / **`dom`** via **`nav_control`** / **`dom_list`** / **`probe_capabilities`** (see **[Terminal CLI peer](cli.md#terminal-cli-peer)**). While a DataChannel is up, a vim-like status strip under the prompt lists connected peer display names; during final ICE/tunnel bring-up both sides show **Connecting...** and lock command input. **Cross-PC** DataChannel would need extra reachability (roughly: signaling such as Firebase + WebRTC STUN, TURN when needed). **Drive / FSA workdirs are not the sync mainline.**

<a id="sync-security"></a>

**BMXt-gate (§35 / §38):** every request that reaches this browser from another device passes one gatekeeper, **BMXt-gate**, before anything runs. It works like SELinux: the decisions (allow, hold, deny, and whether a person may grant a permission right now) all come from one Rust policy (`bmxt-security`, run by the `bmxt-gate` state machine); unknown request types, malformed input, and gate failures are denied; handlers only accept a request the gate has admitted, so a new inbound path cannot skip it; and every decision is recorded in an audit log. **Rust decides, TypeScript only shows and executes (§38.E–H):** reading the stored grants, the roster and the audit log, checking their MACs, the hold queue, expiry, approval and every reply are decided in Rust; the extension's TypeScript only reads storage, passes it to Rust, and carries out what Rust returns (run, reply, store, show). CI (`check:security-host-blind`) fails if TypeScript starts deciding again.

**Changes need approval on the receiving browser (§35):** every state-changing request from a peer (open / close / activate / move tabs, `nav -click|-type`, bookmark changes, settings pushes from the CLI setup excepted) is **held** and listed in the **approval picker** (`hold` column and detail bar), which opens beside the prompt without taking focus. Approval is keyboard-only and happens inside that column: move to it like any picker (→ at the end of the prompt opens the detail bar, → again enters the column), choose the request with ↑↓, type `approve` at the column's own prompt, then type the **confirmation code** shown for that request (a blind Enter cannot approve; the request must also have been visible for a moment). Approval needs an active approval session (`password -session 5|15`); `deny` refuses without one. Nothing runs until you approve; **deny** or letting it expire (60 s) returns a guidance line to the sender. `approve` is not a command of the main prompt, compound lines, the door, MCP or peers. For other browsers in the Family you can approve a **time-limited window** (15 minutes, 1 hour, or until the browser closes); a green bar shows active windows and revokes them. CLI peers and unknown devices are approved one request at a time. Whether a peer counts as a browser comes from the Family roster **sealed with the password-derived key** (§38.F): a roster written while the key was Locked, or edited afterwards, makes every peer "unknown" (one request at a time) until the next pairing or automatic mesh update re-seals it while the key is Open. Roster updates are merged in Rust (§38.K): a re-seal keeps a device's browser kind only when the previous roster verified, so devices from an unverified roster stay "unknown" until they connect again. Each browser tells its peers its own kind and display name when they connect (`peer_announce`); the CLI declares no kind, so it stays "unknown". Give this browser a recognisable name with `sync -setname <name>` — connected peers pick it up immediately and show it in the approval picker and `sync -members`. Approvals are never forwarded: a peer cannot approve on behalf of another device.

Reading another browser's page is a separate, persistent switch, **denied by default**, typed only on the browser being read:

| Command | Effect |
|---------|--------|
| `sync -allow <deviceId> --dom` | Let that device run `dom -list` on this browser |
| `sync -allow <deviceId> --capture` | Let that device take `tab -shot` captures of this browser |
| `sync -allow <deviceId> --all` | Both |
| `sync -deny <deviceId> [--dom\|--capture\|--all]` | Revoke (default `--all`) |

`sync -members` shows the current read grants per device. Update the extension and the CLI together; a peer without §35 support is refused with an update hint.

<a id="sync-audit"></a>

**Audit log (`sync -audit`, §38):** BMXt-gate keeps one record per decision: time, sender device, request type, verdict (allowed · held · denied · approved · refused · expired · rejected · granted · revoked · blocked · tampered), whether approval (`!!!>`) was active (shown as `!!!`), and a reason token. Routine traffic (replies, plain reads, passive navigation such as heartbeats) is not recorded. Records hold only these tokens — never URLs, typed text, or page content — and are stored the same way in every UI language; only the verdict names are translated when shown. `sync -audit` prints the newest 50 (the log keeps up to 500 records for 30 days). The log carries a MAC under the password-derived key: it cannot be read or written while the key is Locked, and a log that was edited is discarded and restarts with a "tampered" record. Run it in the BMXt window of the browser; the CLI keeps no audit log.

<a id="sync-password"></a>

**Password protection (§36):** The Family key and invites are encrypted with a **BMXt password** that only a person knows (Argon2id → AES-256-GCM; at least 10 characters, no control characters). Use the **same password on every device** (each browser and the CLI): invites are encrypted with it and the joining device asks for it. In the extension the password is managed with the **`password`** command (todo §37): it never takes the password as an argument; instead a dedicated **password field** (`type=password`, real key presses only) replaces the prompt line for that one question, and what you type there is never shown, logged, or added to history or completion. The CLI asks at its terminal prompt (`/dev/tty`, no echo). The password is never accepted on the prompt line, in CLI arguments or environment variables, through the door, or via MCP. Do not tell the password to an agent.

<a id="password"></a>

**Terms:** the **key** is either **Locked** or **Open** (like being logged in: Open keeps Family sync running). **Approval** is a short window opened with the password in which you may let other devices and agents change this browser and grant new permissions. It does not give your own commands extra power. While it is active the prompt sign is `!!!>` instead of `>`, and command echoes in the log keep the sign shown when they were entered (one form in every language).

| Command | What it does |
|---------|--------------|
| `password -status` | Key (Locked / Open), Family, approval time left, invite waiting |
| `password -set` | Set the password when none is set (asked twice) |
| `password -unlock` / `password -lock` | Open / lock the key (locking also ends approval and disconnects) |
| `password -change` | Change the password (current, then new twice); existing grants are re-protected |
| `password -session 5` / `password -session 15` | Open approval for 5 or 15 minutes; the prompt shows `!!!>` (closing the BMXt window ends it) |
| `password -join` | Join the invite staged by `sync -pair <code>` with the inviting device's password |
| `password -purge-legacy` | Discard old plain-text data after an update (type `discard` to confirm) |
| `password -reset` | Forgot the password: discard the vault, Family, roster, grants, and staged joins (type `reset` to confirm), then set a new password |

Esc (or `q` / `cancel` on a text question) ends any of these dialogues. Only `password -status` and `password -lock` can be used in a compound line (`&&` / `||` / `;`); the CLI prints guidance instead of running `password`.

The steps of these dialogues and every vault operation are decided in Rust (`bmxt-vault`, §38.K); the extension only shows the questions and stores what Rust returns. The typed password is passed for one step and never kept in the dialogue state. Vault operations in one browser context run one at a time; a refused operation (wrong password, legacy or newer data, no session storage) stores nothing. `password -change` keeps an open approval only when the current key was Open, and is refused like `password -unlock` while old (legacy) or newer data is stored.

| State | What happens |
|-------|--------------|
| Not set / key Locked | Family sync is stopped; the bar and `sync -status` name the `password -set` / `password -unlock` command to run. The key is Locked again after a browser restart (open keys live only in `chrome.storage.session`) |
| Key Open | Sync runs. `password -lock` disconnects at once |
| Approval (5 / 15 min, prompt `!!!>`) | Opened with `password -session 5` or `password -session 15`. **Approve** on held requests, time-limited windows, and `sync -allow` work only during approval; **Deny** and `sync -deny` always work. Approval belongs to this BMXt window: it ends when it expires, when the BMXt window closes, or with `password -lock`, and the prompt returns to `>`; the key itself stays Open |

- Invites are **`bmxt-inv2.…`**. `sync -pair <code>` only stages the invite; run `password -join` and enter the inviting device's password to join (a browser without a password takes the same one). `sync -setup` runs this step for you. Old `bmxt1.…` codes are refused with guidance; a code from a newer BMXt asks you to update.
- Read grants (`sync -allow`) and time-limited windows carry a MAC under a key derived from the password. While locked they count as none. If stored grants were edited, they are treated as none and a warning bar appears; re-grant with `sync -allow`. Changing the password re-protects existing grants.
- **CLI:** `bmxt`, `bmxt setup`, `bmxt daemon -start`, and `sync -pair` ask for the password on the terminal. `bmxt daemon -start` hands the unlocked keys to the background daemon once over a pipe. **Login autostart does not unlock:** an autostarted daemon stays locked and exits with guidance — run `bmxt daemon -start` in a terminal after login. `bmxt exec` and `bmxt mcp` never ask for the password; they use the resident that a person already unlocked. Without a terminal, commands that need the password refuse.

**Updating from an earlier version (breaking):** the old plain-text Family key is **discarded, not migrated** (it may already have been read). On first start the bar above the prompt asks you to run `password -purge-legacy`, which lists what will be removed and kept; the CLI asks for confirmation on the terminal. Nothing is removed or synced until you confirm. Removed — extension: Family membership, roster, discovery cache, read grants, time-limited windows; CLI: `familyId` / `seedB64` in `config.json`, invite / offer / answer ticket files, and `door-token` (recreated). Kept: device id, display name, UI settings, CLI history. Optional backup first: `setting -export` (extension) and a copy of `~/.config/bmxt/bmxt-cli-ui-settings/settings.json` (CLI); neither contains keys. Then set the password, create a new Family on one device, and re-join every other device with a new `bmxt-inv2.` invite (or `bmxt setup`). Update the extension and the CLI together.

<a id="sync-password-forgotten"></a>

**Forgot the password:** it cannot be recovered (nothing on disk can check it). Recreate the Family on every device:

1. **Extension:** run `password -reset` and type `reset` to confirm. It removes the vault, Family membership, roster, read grants, time-limited windows, discovery cache, and staged joins (device id, display name, UI settings, and history stay), then asks for a new password.
2. **CLI:** stop the daemon / REPL, delete the `"vault"` entry from `~/.config/bmxt/config.json` (keep `deviceId` and `displayName`), and run `bmxt` in a terminal to set a new password.
3. Create a new Family on one device and join the others with a new invite (or `bmxt setup`).

**Family list refresh (`tabs_changed`):** After a successful Family tab mutation (`open_tabs` / `tabs_ops`, and local `--close` when used), BMXt broadcasts a lightweight **`tabs_changed`** signal to **all currently connected** Family peers (including notifying the sender). The payload carries **`first`** — a **first-command selection code** (today always **`tab`**; missing `first` from an older peer is treated as **`tab`**). A peer refreshes an open picker only when that code matches (tab picker reacts to **`first: "tab"`** only). Disconnected peers are not notified; they re-pull on the next `--peers` / `--device` list.

**Remote nav acceptance (`sync -remote-nav [--on|--off]`):** Controls whether this browser lets a Family peer drive its tabs with **`nav -enter --device <id> --tab <id>`**. With no flag it prints the current state. Default **on**. When off, incoming `nav_control` is refused with `remote_nav_disabled`, and peers see that because the **`nav_remote_accept`** capability is dropped from this browser's `peer_announce` (re-announced immediately on change). The wire rules (lease, heartbeat, idempotent commits, disconnect handling) are in **[BMXT-WIRE/1](../spec/bmxt-wire.md)**.

**Default is local.** Arbitrary third-party `fetch` stays forbidden (`check:no-fetch`, except the allowlisted **localhost listener client**). CSP **`connect-src`** is **`'self'`** plus the fixed CLI localhost-listener origins only (`http://127.0.0.1:17653` · `http://localhost:17653`). Firefox **`data_collection_permissions: none`** stays. In-page scripting (**nav** / **`dom`** / **`search --page`**) remains **https-only** — general `http://` DOM is still not scriptable; the localhost host grant is for connection setup only.

**UX:** First Family join: **`sync -setup`** (or `-pair`). It is a **prompt dialogue** (todo §37, `shared/lib/features/sync/dialogue/`): numbered choices (create / join / continue the Family, then offer / answer role), then the code exchange. For a code you produced, type `c` to copy it to the clipboard or `s` to save a ticket file; for the peer's code, paste the body (`bmxt-inv2.…` / `bmxt-rtc1.…`) on the prompt line and press Enter, or type `o` to open the peer's ticket file. Codes are never written to the log in full (only a prefix and length). When the vault is locked or has no password, the dialogue asks for it first in the password field; joining with an invite asks for the inviting device's password. `b` goes back, Esc or `q` cancels. When the handshake completes, the dialogue ends by itself. The steps, the reading of answers, pasted codes and ticket files, and every message are decided in Rust (`bmxt-sync`, §38.K); the extension only shows the questions and runs what Rust asks for (create the invite / offer / answer, copy, save or open a file, the password field). After disconnect: both sides **`sync -connect <peerDeviceId>`** with the same dialogue, **or** reopen the BMXt prompt while the CLI localhost listener is up for Family-authenticated auto-reconnect (**0.96.3**: local hub auto-reconnect; **`setting` `sync-enabled`** ON/OFF applies immediately). A fixed banner above the prompt shows the connected hub type; **`sync -status`** includes extension ↔ CLI version compatibility lines. The setting picker sync panel covers setup guide, display-name edit, and sync enable.

**Module layout:** **`shared/lib/features/sync/`** (setup / connect dialogue · link status · bus RPCs). Host UI applies Wasm **`UiAction`** kinds (`sync_setup` … `sync_open`, **`sync_bookmark_send`**) via a thin facade. I/O goes through **stabilizers** (discovery / peer host / command bus / memory queue). Bus RPCs include `tabs_list` / `search_query` / `open_tabs` / **`bookmarks_import`** / **`bookmarks_ops`** / **`tabs_ops`** / **`tabs_changed`** (`first` + `reason`) / **`probe_capabilities`** / **`dom_list`** / **`nav_control`**.

**Peer host** is the **BMXt prompt window** (`bmxt.html`) only — no offscreen document and no dedicated peer tab. The DataChannel lasts while that window stays open (and until an explicit re-handshake replaces the session). ICE uses **host candidates only** (no public STUN/TURN on the local path).

**Mesh:** User-facing connect stays “handshake with any one live Family member.” After that link is up, BMXt **automatically completes a full mesh** (in-band `mesh_peers` / `mesh_signal` over existing DataChannels) so every prompt can reach every other connected peer directly — no hub relay for tab ops. Who offers to whom, which peers count as live, the retry budget for a failed offer, and whether a relayed `mesh_signal` is forwarded, accepted or dropped are decided in Rust (`bmxt-sync`, §38.K) and shared by the extension and the CLI; the same goes for whether `sync -connect` may target a device, whether an incoming handshake code is accepted, and whether the localhost listener may connect. The extension only runs the WebRTC calls Rust asks for; CI (`check:sync-host-blind`) fails if TypeScript starts deciding again.

