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

**Current capability after connect:** `sync -ping` on the peer; cross-browser **`tab -list` / `search -list`** (and **`bookmark -list` / `history -list`** via the same search scopes) with `--device <id>` / `--peers` (DataChannel RPC); send URLs with `tab -send` / `tab -list | tab -send <deviceId>` (group titles preserved) and optional **`--close`**; send bookmarks with **`bookmark -send <deviceId> [--open|--save|--both]`** (open tabs and/or **`bookmarks_import`** on the peer); peer bookmark mutate via **`bookmarks_ops`** (create / create_folder / remove / move — extension + CLI); tab picker **`:move`** to a **remote window/tab/group row** copies to that peer (default; **`move --close`** for copy-then-close); **`tab -list --peers | browse`** can also **move / close / Enter-activate / reload** remote rows over **`tabs_ops`** within the same peer (group create / new-window on remote rows are still local-only). The **Terminal CLI peer** can list from one browser and open/send to another with **independent source / destination** picks, and can remote-drive peer **`nav`** / **`dom`** via **`nav_control`** / **`dom_list`** / **`probe_capabilities`** (see **[Terminal CLI peer](cli.md#terminal-cli-peer)**). While a DataChannel is up, a vim-like status strip under the prompt lists connected peer display names; during final ICE/tunnel bring-up both sides show **Connecting...** and lock command input. **Cross-PC** DataChannel would need extra reachability (roughly: signaling such as Firebase + WebRTC STUN, TURN when needed). **Drive / FSA workdirs are not the sync mainline.**

<a id="sync-security"></a>

**Changes need approval on the receiving browser (§35):** every state-changing request from a peer (open / close / activate / move tabs, `nav -click|-type`, bookmark changes, settings pushes from the CLI setup excepted) is **held** and shown in an approval prompt under the BMXt prompt. Nothing runs until you click **Approve** there; **Deny** or letting it expire (60 s) returns a guidance line to the sender. For other browsers in the Family you can approve a **time-limited window** (15 minutes, 1 hour, or until the browser closes); a green bar shows active windows and revokes them. CLI peers and unknown devices are approved one request at a time. Approvals are never forwarded: a peer cannot approve on behalf of another device.

Reading another browser's page is a separate, persistent switch, **denied by default**, typed only on the browser being read:

| Command | Effect |
|---------|--------|
| `sync -allow <deviceId> --dom` | Let that device run `dom -list` on this browser |
| `sync -allow <deviceId> --capture` | Let that device take `tab -shot` captures of this browser |
| `sync -allow <deviceId> --all` | Both |
| `sync -deny <deviceId> [--dom\|--capture\|--all]` | Revoke (default `--all`) |

`sync -members` shows the current read grants per device. Update the extension and the CLI together; a peer without §35 support is refused with an update hint.

<a id="sync-password"></a>

**Password protection (§36):** The Family key and invites are encrypted with a **BMXt password** that only a person knows (Argon2id → AES-256-GCM; at least 10 characters, no control characters). Use the **same password on every device** (each browser and the CLI): invites are encrypted with it and the joining device asks for it. The password is typed only in the extension's **password panel** (a dedicated page opened with **Password panel** in the bar above the prompt) and at the CLI's terminal prompt (`/dev/tty`, no echo) — never on the prompt line, in CLI arguments or environment variables, through the door, or via MCP. Do not tell the password to an agent.

| State | What happens |
|-------|--------------|
| Not set / locked | Family sync is stopped; the bar and `sync -status` say what to do. A browser is locked again after it restarts (unlocked keys live only in `chrome.storage.session`) |
| Unlocked | Sync runs. **Lock** (bar or panel) disconnects at once |
| Approval session (5 / 15 min) | Opened with the password in the panel, like `sudo`. **Approve** on held requests, time-limited windows, and `sync -allow` work only inside a session; **Deny** and `sync -deny` always work |

- Invites are **`bmxt-inv2.…`**. `sync -pair <code>` only stages the invite; enter the password in the panel to join (a browser without a password sets the same one there). Old `bmxt1.…` codes are refused with guidance; a code from a newer BMXt asks you to update.
- Read grants (`sync -allow`) and time-limited windows carry a MAC under a key derived from the password. While locked they count as none. If stored grants were edited, they are treated as none and a warning bar appears; re-grant with `sync -allow`. Changing the password re-protects existing grants.
- **CLI:** `bmxt`, `bmxt setup`, `bmxt daemon -start`, and `sync -pair` ask for the password on the terminal. `bmxt daemon -start` hands the unlocked keys to the background daemon once over a pipe. **Login autostart does not unlock:** an autostarted daemon stays locked and exits with guidance — run `bmxt daemon -start` in a terminal after login. `bmxt exec` and `bmxt mcp` never ask for the password; they use the resident that a person already unlocked. Without a terminal, commands that need the password refuse.

**Updating from an earlier version (breaking):** the old plain-text Family key is **discarded, not migrated** (it may already have been read). On first start the extension shows a discard panel and the CLI asks for confirmation on the terminal; nothing is removed or synced until you confirm. Removed — extension: Family membership, roster, discovery cache, read grants, time-limited windows; CLI: `familyId` / `seedB64` in `config.json`, invite / offer / answer ticket files, and `door-token` (recreated). Kept: device id, display name, UI settings, CLI history. Optional backup first: `setting -export` (extension) and a copy of `~/.config/bmxt/bmxt-cli-ui-settings/settings.json` (CLI); neither contains keys. Then set the password, create a new Family on one device, and re-join every other device with a new `bmxt-inv2.` invite (or `bmxt setup`). Update the extension and the CLI together.

<a id="sync-password-forgotten"></a>

**Forgot the password:** it cannot be recovered (nothing on disk can check it). Recreate the Family on every device:

1. **Extension:** back up UI settings with `setting -export`, remove and reinstall the extension (this clears its storage), restore with `setting -import`, then set a new password in the password panel.
2. **CLI:** stop the daemon / REPL, delete the `"vault"` entry from `~/.config/bmxt/config.json` (keep `deviceId` and `displayName`), and run `bmxt` in a terminal to set a new password.
3. Create a new Family on one device and join the others with a new invite (or `bmxt setup`).

**Family list refresh (`tabs_changed`):** After a successful Family tab mutation (`open_tabs` / `tabs_ops`, and local `--close` when used), BMXt broadcasts a lightweight **`tabs_changed`** signal to **all currently connected** Family peers (including notifying the sender). The payload carries **`first`** — a **first-command selection code** (today always **`tab`**; missing `first` from an older peer is treated as **`tab`**). A peer refreshes an open picker only when that code matches (tab picker reacts to **`first: "tab"`** only). Disconnected peers are not notified; they re-pull on the next `--peers` / `--device` list.

**Remote nav acceptance (`sync -remote-nav [--on|--off]`):** Controls whether this browser lets a Family peer drive its tabs with **`nav -enter --device <id> --tab <id>`**. With no flag it prints the current state. Default **on**. When off, incoming `nav_control` is refused with `remote_nav_disabled`, and peers see that because the **`nav_remote_accept`** capability is dropped from this browser's `peer_announce` (re-announced immediately on change). The wire rules (lease, heartbeat, idempotent commits, disconnect handling) are in **[BMXT-WIRE/1](../spec/bmxt-wire.md)**.

**Default is local.** Arbitrary third-party `fetch` stays forbidden (`check:no-fetch`, except the allowlisted **localhost listener client**). CSP **`connect-src`** is **`'self'`** plus the fixed CLI localhost-listener origins only (`http://127.0.0.1:17653` · `http://localhost:17653`). Firefox **`data_collection_permissions: none`** stays. In-page scripting (**nav** / **`dom`** / **`search --page`**) remains **https-only** — general `http://` DOM is still not scriptable; the localhost host grant is for connection setup only.

**UX:** First Family join: **`sync -setup`** (or `-pair`). Handshake UI is a dedicated **wizard** under **`shared/lib/features/sync/wizard/`** (not a long terminal dump): **COPY** puts the Family invite (`bmxt-inv2.…`, encrypted with the password) or handshake (`bmxt-rtc1.…`) on the clipboard; the peer pastes the code body in the wizard paste field (an invite then asks for the password in the password panel). When the handshake completes, the wizard closes automatically. After disconnect: both sides **`sync -connect <peerDeviceId>`** with the same wizard flow, **or** reopen the BMXt prompt while the CLI localhost listener is up for Family-authenticated auto-reconnect (**0.96.3**: local hub auto-reconnect; **`setting` `sync-enabled`** ON/OFF applies immediately). A fixed banner above the prompt shows the connected hub type; **`sync -status`** includes extension ↔ CLI version compatibility lines. The setting picker sync panel covers setup guide, display-name edit, and sync enable.

**Module layout:** **`shared/lib/features/sync/`** (wizard · link status · bus RPCs). Host UI applies Wasm **`UiAction`** kinds (`sync_setup` … `sync_open`, **`sync_bookmark_send`**) via a thin facade. I/O goes through **stabilizers** (discovery / peer host / command bus / memory queue). Bus RPCs include `tabs_list` / `search_query` / `open_tabs` / **`bookmarks_import`** / **`bookmarks_ops`** / **`tabs_ops`** / **`tabs_changed`** (`first` + `reason`) / **`probe_capabilities`** / **`dom_list`** / **`nav_control`**.

**Peer host** is the **BMXt prompt window** (`bmxt.html`) only — no offscreen document and no dedicated peer tab. The DataChannel lasts while that window stays open (and until an explicit re-handshake replaces the session). ICE uses **host candidates only** (no public STUN/TURN on the local path).

**Mesh:** User-facing connect stays “handshake with any one live Family member.” After that link is up, BMXt **automatically completes a full mesh** (in-band `mesh_peers` / `mesh_signal` over existing DataChannels) so every prompt can reach every other connected peer directly — no hub relay for tab ops.

