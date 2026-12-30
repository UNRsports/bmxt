# cli

<a id="terminal-cli-peer"></a>

### Terminal CLI peer (`hosts/cli`)

**Status (todo §10–§21):** A Rust-only Family peer binary **`bmxt`** under **[`hosts/cli/`](../../hosts/cli/README.md)** talks to the browser extension over the **same WebRTC DataChannel bus** (host ICE, `bmxt-rtc1.`). No native messaging / CDP. Shares the **BMXt POSIX Profile** I/O contract with the extension (todo §13); oneshot **`bmxt exec`** (todo §14); stdio **MCP facade** **`bmxt mcp`** (same `/v1/exec`); Profile gates when adding commands (todo §15); bookmark / history / cross-browser send parity (todo §16); peer **`aboutbmxt` / `dom` / `nav`** over RPC (todo §17); independent ratatui pickers (todo §18); command-base pickers + optional **`--focus`** (todo §19); main-screen candidate menu (todo §20); **connection-host daemon** + **`bmxt system` process inventory** (todo §21 — preferred door owner so REPL exit does not tear down the tunnel; MCP/client processes are listed separately from daemon lifecycle).

| Topic | Current behavior |
|-------|------------------|
| **Setup (`bmxt setup`)** | Anaconda-style hub/spoke TUI (todo §33). Family (created when missing) → connection host (uses the daemon if running, otherwise this process owns the door) → browser extension → settings push → optional items (start the daemon at login · Cursor MCP config · save an answer file). Open the shown **`http://127.0.0.1:17653/setup#c=…`** (valid 5 minutes, single use) **in a browser that has the BMXt extension** (`o` launches the default browser; if it lacks the extension, open the URL manually). When the page and the terminal show the same **6-digit code**, approve with **`y`** in the terminal. The extension joins the Family; pressing the page button opens the prompt window, which connects over WebRTC. The settings push **overwrites all UI settings in the browser** (within a 10-minute acceptance window, single use, previous settings backed up inside the extension). **Recommended on first use.** The first screen picks the language (日本語 / English), saved as the CLI UI locale (also sent with the settings push; changeable from the hub's **Language** item). **Add a browser** joins further browsers one at a time (same page + 6-digit code; right after approval choose whether to push settings to that browser; `a` adds another, also from the final screen). With an existing Family the hub starts on it. While the first browser still waits for its push, run Begin first (one setup claim at a time). The wizard can also be started from the REPL with **`setup`** (`setup --answers <file>`), reusing the REPL's connection host. `setup` is also a bmxt-core command: Tab completes `setup` / `--answers` / `help`, and `setup help` (also in `help`) shows the manual. In the extension prompt and `bmxt exec`, `setup` only prints guidance (exit 1). Older extensions (without `setup_session` / `settings_apply`) get a warning and the push is skipped. If the setup page cannot be used (old extension, missing permission), press **`f`** in the browser spoke to join with the Family invite code instead (`sync -pair <code>` in the BMXt prompt, or **`w`** to write an owner-only invite file); this path skips the settings push. Autostart can be left unchanged, registered, or removed. `setting -restore-setup` in the extension brings back the settings from before the push. `bmxt setup --answers <file>` preselects choices from an answer file (code approval is never skipped). **Breaking:** sealed envelopes are v2 only (v1 rejected) — update both the CLI and the extension. **§36:** the browser must be unlocked first (`password -set` or `password -unlock` at its BMXt prompt) before the setup page can claim (otherwise the page says so); a key-generation mismatch asks you to update. |
| **Password (§36)** | The Family key in `~/.config/bmxt/config.json` is stored only inside an encrypted **`vault`** (Argon2id → AES-256-GCM); no plain `seedB64`. `bmxt`, `bmxt setup`, `bmxt daemon -start`, and `sync -pair <bmxt-inv2.…>` ask for the password on the terminal (`/dev/tty`, no echo; never from arguments, environment, the door, or MCP). Use the same password as in the browsers; invites (`bmxt-inv2.`) are encrypted with it. Without a terminal these commands refuse with guidance; `bmxt exec` / `bmxt mcp` never ask and use the unlocked resident. Old plain-text data is discarded after a terminal confirmation (device id, display name, `settings.json`, history are kept). Details, update steps, and the forgotten-password procedure: **[sync → Password protection](sync.md#sync-password)**. |
| **Daemon (preferred resident)** | `bmxt daemon -start` / `-close` only (aliases without `-` also accepted; **no** `-list` on daemon). Background **door + WebRTC hub** without REPL; pid under `~/.config/bmxt/daemon.pid` (config dir). Requires Family and the password (§36): `-start` asks for it on the terminal and hands the unlocked keys to the daemon once over a pipe. **Login autostart does not unlock** — an autostarted daemon stays locked and exits with guidance; run `bmxt daemon -start` in a terminal. **OS:** Linux / macOS / Windows. **`-close`** prefers loopback **`POST /v1/daemon/shutdown`** (enabled only on `bmxt daemon run`; 404 if a REPL owns the door); force-kill is fallback. While the daemon pid is alive, `bmxt` / `bmxt repl` **do not** bind `:17653` and **attach as an Interactive controller** (local pickers; peer I/O via `POST /v1/hub/rpc`); `bmxt exec` / `bmxt mcp` stay on `POST /v1/exec`; `quit` does not stop the daemon. |
| **CLI ↔ daemon roles** | **Daemon** = connection host (door + WebRTC). **REPL** with daemon up = Interactive **controller** (UI local, peers via `/v1/hub/rpc`). **REPL** with no daemon = legacy collocated host (binds door). **`exec` / `mcp`** = NonInteractive clients (`/v1/exec` only). Clap top-level is host modes — grammar is REPL or `bmxt exec -- '…'`, not bare `bmxt tab …`. SoT: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) · [`hosts/cli/README.md`](../../hosts/cli/README.md). |
| **System (process inventory)** | `bmxt system -list` / `-close <pid>` (clap host only). **`-list`:** daemon status (pid-file + door up/down) then local processes whose argv0 basename is `bmxt` / `bmxt.exe`, with roles `daemon` / `mcp` / `exec` / `repl` / `daemon-ctl` / …; pid-file match marked `[daemon.pid]`. The invoking **`system -list` / `-close` process itself is omitted** (so an empty inventory means nothing leftover). **`-close <pid>`:** stops a **listed** BMXt process only (arbitrary PIDs refused; cannot close self). Daemon-role / pid-file target → HTTP shutdown first, then force-kill; other roles → TERM then force-kill (Windows: force path). |
| **Direct start (legacy resident)** | `bmxt` or `bmxt repl` opens a REPL (**Interactive** · `CommandIo` → process FDs). With Family joined and **no live daemon pid**, CLI also serves the **localhost HTTP listener** on `http://127.0.0.1:17653/` (binds **127.0.0.1 only**, Family-authenticated `GET /v1/hello` · `POST /v1/handshake/offer` · `POST /v1/exec`; `POST /v1/daemon/shutdown` returns **404** on REPL-owned door). |
| **One-shot (`exec`)** | With a resident **daemon or REPL** listening, `bmxt exec -- 'sync -status'` / `bmxt exec -- 'tab -list --peers'` runs **NonInteractive** on the resident (`POST /v1/exec`), prints **stdout/stderr**, and exits with the Profile status (LLM / scripts). No `| picker` / handshake ask / zenity. No resident → clear error, exit **1**, no hang. |
| **MCP (`bmxt mcp`)** | Stdio MCP server (facade): MCP client launches `bmxt mcp`; each `tools/call` POSTs to the resident `/v1/exec`. Does **not** bind `:17653`. Typed tools + `bmxt_run` escape hatch — see **[Using BMXtCLI with MCP](#bmxt-cli-mcp)**. |
| **Door security** | Extension routes (`/`, `GET /v1/hello`, `POST /v1/handshake/offer`) are Family-sealed; CORS allows only `chrome-extension://` / `moz-extension://` origins, and `http(s)://` page origins get **403**. **Setup routes** (`GET /setup`, `/setup/app.js`, `/setup/app.css`, `POST /v1/setup/claim`, `POST /v1/setup/claim/{claimId}`) exist only while `bmxt setup` has a window open (otherwise **404**); the claim API requires an extension `Origin`. CLI routes (`POST /v1/exec`, `/v1/hub/rpc`, `/v1/daemon/shutdown`) require **`Authorization: Bearer <door-token>`** from `~/.config/bmxt/door-token` (Unix 0600; created by the door owner; no expiry — delete + restart to rotate). Missing / wrong token → **401**; any `Origin` → **403**. All routes require `Host: 127.0.0.1:17653` or `localhost:17653`. `bmxt exec` / `bmxt mcp` / attached REPL / `daemon -close` send the token automatically; **direct HTTP callers must add it**. Old `bmxt` client + new resident → 401 with update / restart guidance. SoT: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) (**Door security**). |
| **Auto-connect** | Open the BMXt prompt in each browser — Family-authenticated connection setup to the CLI localhost listener retries in the background (todo §11). Unrelated localhost services that fail Family membership verification are ignored. Clipboard / file remain full fallbacks. |
| **Prompt** | Family ready → **`BMXt>`** (accepting commands). Not in a Family → **`BMXt*>`**. |
| **Connection logs** | Normal scrollback lines (`connection` / `datachannel` / `connected: …`). While `BMXt>` is waiting, async logs are **queued and drained above the prompt** (crossterm main-screen redraw; not rustyline). ICE `checking` noise is suppressed. |
| **Peer drop vs exit** | Last peer tunnel closes while the REPL stays up → i18n “peer closed; listener keeps running” (`LANG=ja*` → Japanese). **`quit` / `exit` / EOF** ends the **`bmxt` process** (no “still listening” claim). |
| **Connect (fallback)** | `bmxt sync-connect [--offer]`, or REPL `sync -offer` / `sync -accept` (Enter / `:pick` via `zenity` / `kdialog`). |
| **Handshake files** | Offer/answer JSON under `~/.config/bmxt/`; OSC-8 `file://` when supported. Prefer `@path.json` over bare `bmxt-rtc1.` paste. |
| **UI settings / i18n** | `~/.config/bmxt/bmxt-cli-ui-settings/settings.json` (export v2 layout). Locale: committed → env → `en`. REPL: `setting -list` / `-set` (immediate save); `-save` / `-cancel` close aliases (todo §12). `\| picker` for settings is CLI-only unsupported. `setting -set log-level` is stored and listed only; it filters the browser prompt's `[sync]` log. `setting -log-export` is browser-only; the REPL points to the extension. |
| **Command grammar** | Same as the extension via **`bmxt-core`** (`default-features = false`, no WASM in the CLI link). Examples: `tab -list --peers \| picker`, `bookmark -list --device <id>`, `history -list --device \| picker`, `tab -send <deviceId> …`, `bookmark -send <deviceId> --open\|--save\|--both …`, `sync -ping <deviceId>`, `aboutbmxt` / `aboutbmxt -system`. |
| **Line editor / Tab** | Main-screen line editor (**crossterm**; not rustyline). History (`↑↓`, `~/.config/bmxt/history`). **Ctrl+R** reverse incremental history search (same as the extension: type to filter · Ctrl+R/↓ older · ↑ newer · Enter accepts into the prompt without running · Esc cancels). **`setting -set prompt-fire on\|off`** (immediate save, Tab-completable) toggles yellow text-cell particles from the caret on the **CLI-managed band only** (`BMXt>` row + overlays below; history above the prompt is left as-is). **Grey remainder hint** is visual only while the candidate menu is closed (**Right** moves the caret only — never commits, same as the extension). **Tab** opens a candidate **overlay** (empty line → all first tokens). **CLI-only:** typing a **non-empty partial token at EOL** also auto-opens when there are matches (e.g. `nav en` → `-enter`; empty typed stays Tab-only). **↑↓** / **Tab** move · **Enter** rewrites that same base `BMXt>` line and may offer the next tier (**does not run**) · **Esc** or **↑** at top dismisses until Tab · **substring** match (from 1 char; prefix hits ranked first) · replace span **reverse-video**. Prompt **Enter** (menu closed) runs the line. After a list producer `-list`, Tab offers **`\| picker`** (and other pipe consumers). After a typed **`\|`**, Tab completes bare consumer names (`picker`, `close`, …). |
| **No local browser inventory** | CLI has no Chrome/Firefox APIs. Bare `bookmark -list` / `history -list` **fan out** to connected peers via **`search_query`** (flat hits). `bookmark -add` / `-folder` / `-remove` / `-move` go through peer **`bookmarks_ops`**. `history -delete*` is **unsupported** on CLI (peer history delete is out of scope). Backup/restore stay extension-only. |
| **CLI bridge storage** | When a browser on the same PC uses `setting -storage bridge` or `setting -snapshot-storage bridge`, the CLI keeps a mirror of its settings and snapshots under `~/.config/bmxt/bridge/<chrome\|brave\|firefox>/bmxt-ui-settings/` (feature **`file_transfer`**). Files of up to about 50 MB travel in chunks and are written only after their size and SHA-256 match. An interrupted or cancelled transfer is discarded. The CLI updates `snapshots/index.json` as each snapshot lands and refuses to overwrite snapshots of an unknown version. The browser's internal copy stays canonical. |
| **Snapshot search and `--open-file`** | Inbound **`search_query`** for `search -list --snapshot` searches Markdown directly under every `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/` and skips `snapshots/cache/`. The extension's **`snapshot --open-file`** is sent to this CLI when it advertises **`snapshot_file_open`**: **`snapshot_file_open`** opens a jailed bridge file (including another browser's subdirectory) or a staged open-cache copy; a **`file_transfer`** upload writes that copy under `~/.config/bmxt/open-cache/<browser>/snapshots/`. The CLI REPL opens an existing bridge file with the OS default app; NonInteractive `bmxt exec` prints the Markdown. Missing CLI / old CLI is explained on the extension prompt. Spec: **[BMXT-WIRE/2](../spec/bmxt-wire.md)**. Search results on the CLI show where each hit lives. |
| **Snapshot commands on a browser** | `snapshot -save`, `-watch`, `-unwatch`, `-watch-list`, `-scan`, `-read`, and the `-rule-*` commands except `-rule-pick` run on a connected browser. Name it with **`--device <id>`**, or omit it when exactly one browser is connected. Reads use **`snapshot_query`**; changes use **`snapshot_ops`** and wait for approval on that browser unless a standing allow covers them (`-rule-delete` is always approved one at a time). `-read` and `-rule-preview` show up to the first 2 MB. Saves started from the CLI transfer to the bridge in the background. |
| **Source peer (`--device`)** | **`--device <id>`** lists that peer only (oneshot stdout). Bare **`--device`** (no id) is a valid plan: plain run → exit **2**; Interactive **`… --device \| picker`** → numbered connected-peer pick (auto-select when only one peer), then the existing URL/tab picker. Same for **`tab`** / **`bookmark`** / **`history`** / **`search -list`**. |
| **Destination peer (open / send)** | Flat URL picker (`bookmark` / `history` / peer `search`): **Space** marks URLs → **Enter** → destination-peer list → **Tab** marks one or more peers → **Enter** opens on all marked (or the highlighted peer if none marked). **Source and destination are independent** (list from browser A, open/send to browser B). Typed CUI still uses **`tab -send <deviceId>`** / **`bookmark -send <deviceId> [--open\|--save\|--both]`** (and pipes). CLI **`--close`** is skipped (no local tabs). |
| **Tab picker / `--focus`** | `tab -list --peers \| picker` opens a ratatui picker under **`hosts/cli/src/picker/`**. Pickers **assemble** typed lines (`tab -activate <tabId> --device <peerId> [--focus]`) and run them through **`run_line` / `DispatchBundle`** — no direct `tabs_ops` from Enter. One-time **y/N** before picker can add **`--focus`** (bring the peer browser window forward); oneshot `tab -activate … --focus` does the same. **Enter** activates on the owning peer (ids are per-browser); picker **stays open** until **q** / **Esc**. Open picker **follows Family `tabs_changed`** (same `first: "tab"` rule as the extension) and re-fetches the list while preserving selection when possible. |
| **`aboutbmxt` / `dom` / `nav` (CLI)** | Shared grammar: **`aboutbmxt`** / **`aboutbmxt -system`**; discrete **`nav -click\|-move\|-type --tab … --path … [--device …]`** and **`nav -scroll --tab … --up\|--down […] --device <id>`** (NonInteractive / MCP; scroll is not held and requires `--device` on the CLI); oneshot **`dom -list --device <id> --tab <n> […]`** → **`HostEffect::DomList`** / peer **`dom_list`**; optional **`--scroll-scan`** / **`--scroll-step-vh`** / **`--scroll-max`** / **`--scroll-stable`** for lazy-load observe. Remote lists include DOM paths by default. Interactive **CLI-only** **`dom -wizard`** (assembles typed `dom -list`) / **`nav -enter`** drive the peer **HUD** via **`nav_control`** (arrows = 24px free-move · Alt+arrows = 72px · Enter = `click` · **keeps terminal focus**; avoid Shift+arrows). **`nav -exit`** disarms. After replacing the `bmxt` binary, restart **`bmxt daemon`** (or legacy resident) so door parse picks up new flags. |
| **Mesh** | First peer via localhost listener or manual connection setup; additional Family peers join over in-band mesh (CLI acts as introducer; tab ops are not hub-relayed). |
| **Build** | `cargo build -p bmxt-cli` → `target/debug/bmxt` (release: `cargo build --release -p bmxt-cli`). Package version lives in **[`hosts/cli/Cargo.toml`](../../hosts/cli/Cargo.toml)** (`version = "…"`) — the **workspace root** [`Cargo.toml`](../../Cargo.toml) has **no** package version. |
| **Prebuilt** | GitHub Releases tagged **`cli-v*`** — see **[BMXtCLI GitHub Releases](#bmxt-cli-releases)** (binaries + `SHA256SUMS.txt` + Release body from [`hosts/cli/release-notes.json`](../../hosts/cli/release-notes.json)). |

**Cold start (same PC):** **Recommended first run: `bmxt setup`** (does the steps below in one wizard). Manually: (1) join the same Family on CLI + browsers · (2) prefer **`bmxt daemon -start`** (or legacy `bmxt`) · (3) open each BMXt prompt window → Family-authenticated auto-reconnect · (4) open `bmxt` / `bmxt repl` → attaches to the daemon as a controller and can use peers immediately. Verify with **`bmxt system -list`**. Stop the daemon with **`bmxt daemon -close`** (or **`bmxt system -close <pid>`** for a specific listed process such as a leftover `mcp`); stop a legacy REPL with **`quit`** / **`exit`** (`quit` on an attached REPL does **not** stop the daemon).

<a id="bmxt-cli-llm"></a>

#### Using BMXtCLI with an LLM

Model: **one resident process + many oneshot clients** — same idea as **`docker exec`** against a running container (not `docker run` every time).

| Role | Command | Binds `:17653`? |
|------|---------|-----------------|
| **Resident (server)** | **`bmxt daemon -start`** (preferred · todo §21) or legacy `bmxt` / `bmxt repl` | Yes (when Family is joined) |
| **LLM / script (client)** | `bmxt exec -- '<grammar line>'` | **No** — `POST /v1/exec` only |
| **MCP client process** | `bmxt mcp` (stdio JSON-RPC; preferred for Cursor / Claude Desktop) | **No** — same door via tools |

**Setup (human or bootstrap, not per LLM turn):**

1. Join the same Family on CLI and browsers; open a BMXt prompt window so a peer can auto-connect.
2. Start **one** resident: prefer `bmxt daemon -start` (check with `bmxt system -list`); or legacy `bmxt` / `bmxt repl`. Confirm the localhost listener is up (`http://127.0.0.1:17653/`).
3. Point the agent at the `bmxt` binary (e.g. `target/release/bmxt` or a PATH install). Stop the daemon with `bmxt daemon -close` when finished (or `bmxt system -close <pid>` for a specific BMXt process).

**Each LLM / tool turn** — run the **subcommand** `bmxt exec` as a normal oneshot shell command (do **not** start another `bmxt` / `bmxt repl`):

```bash
# Quote the grammar line so the shell does not treat `|` as a pipe.
./path/to/bmxt exec -- 'sync -status'
./path/to/bmxt exec -- 'tab -list --peers'
./path/to/bmxt exec -- 'bookmark -list --device <id>'
./path/to/bmxt exec -- 'history -list --device <id>'
./path/to/bmxt exec -- 'tab -send <deviceId> https://example.com --group MyGroup'
./path/to/bmxt exec -- 'bookmark -send <deviceId> --save https://example.com'
./path/to/bmxt exec -- 'dom -list --device <id> --tab <n> --html --scroll-scan'
./path/to/bmxt exec -- 'nav -click --device <id> --tab <n> --path 0.1.2'
./path/to/bmxt exec -- 'help'
echo $?   # Profile exit: 0 success · 1 failure · 2 misuse · 127 unknown
```

| Channel | Meaning for the agent |
|---------|------------------------|
| **stdout** | Command result lines only |
| **stderr** | Diagnostics (usage, errors, “resident missing”) |
| **exit** | Process status — same BMXt POSIX Profile as the extension |

**Not the shell builtin `exec`:** Agents with `run_shell_command` (Gemini CLI, etc.) often refuse “exec” because they think it means attaching to an interactive TTY or replacing the shell process. **`bmxt exec` is unrelated** — it is a **CLI subcommand** that starts a **new short-lived process**, `POST`s `http://127.0.0.1:17653/v1/exec`, prints stdout/stderr, and exits. No stdin attach to the resident REPL is required. Always write the full argv (`bmxt exec -- '…'`), never bare shell `exec`.

**Do not (common failure):**

- Launch a **second** `bmxt` / `bmxt repl` from the agent — door bind fails with `Address already in use` (port **17653**), while the banner may still look “ready”.
- Expect `| picker`, handshake ask, or zenity inside `bmxt exec` — NonInteractive refuses them (configure delivery / connection in the REPL first).
- Assume cold-start self-contained peer bring-up inside one `bmxt exec` — that path is out of scope; keep the resident up.
- Pass an unquoted `|` to the shell (`… | picker`) — bash looks for an external `picker` binary; quote the whole grammar line.

**Tool-definition hint for agents (copy-paste):** “Resident `bmxt` is already listening on 127.0.0.1:17653. For each browser/Family action, run exactly one shell command of the form `./path/to/bmxt exec -- '<grammar line>'` via your normal shell tool. This is the BMXt oneshot client (HTTP POST), **not** the shell builtin `exec`, and it does **not** attach to the resident process stdin. Never start `bmxt` or `bmxt repl`. Never use bare `exec`.” Prefer MCP when available — see **[Using BMXtCLI with MCP](#bmxt-cli-mcp)**.

**Out of scope for this host:** Painting `nav` / `dom` page overlays **inside the terminal** (peer overlay remote-control via `nav -enter` / `dom_*` RPC is in scope — todo §17); settings `| picker` / FSA; peer history delete; CLI `bookmark|history -backup/-restore`; native messaging; public STUN/TURN on the default path; local CA / HTTPS CLI; true incremental chunk delivery over exec IPC; folder/date tree TUI on CLI (flat `search_query` only until todo §16.7); multi-daemon / multi-door (one door `:17653` for now · todo §21). Contract: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) · checklist: `_context/todo.md` §11–§21.

<a id="bmxt-cli-mcp"></a>

#### Using BMXtCLI with MCP

**Model Context Protocol** support is a **stdio facade** on the CLI host only (`bmxt mcp` → resident `POST /v1/exec`). No extension store update is required; ship a new `bmxt` binary. SoT: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) (MCP section) · code: [`hosts/cli/src/mcp/`](../../hosts/cli/src/mcp/).

**Setup:** same resident as the LLM/`exec` path — prefer **`bmxt daemon -start`** (Family joined, door on `127.0.0.1:17653`). Register the MCP server in the client (absolute path to `bmxt` recommended):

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

**Cursor:** put that JSON in **`~/.cursor/mcp.json`** (user-wide) or **`<project>/.cursor/mcp.json`** (this repo only). Then **Settings → MCP** and enable **bmxt**. Cursor launches `bmxt mcp` as a stdio subprocess; keep the daemon (or legacy REPL) running separately. After replacing the binary, toggle the MCP server off/on (or restart Cursor) so the new process is picked up.

| Tool | Kind | Grammar (assembled) |
|------|------|---------------------|
| `bmxt_run` | Escape hatch | raw `{ "line": "…" }` |
| `bmxt_help` | Read | `help` |
| `sync_status` / `sync_members` / `setting_list` | Read | `sync -status` · `sync -members` · `setting -list` |
| `tab_list` / `bookmark_list` / `history_list` / `search_list` / `dom_list` | Read | list commands + optional `--peers` / `--device` / query / CLI `dom` flags (`dom_list` supports **`scroll_scan`** → `--scroll-scan`; remote rows include paths by default) |
| `tab_shot` | Read (image) | `tab -shot --device --tab` → DOM schematic JPEG as MCP **image** ContentBlock (+ meta / `tab-shot-target:` paths) |
| `tab_activate` / `tab_send` / `open_url` / `bookmark_send` | Mutating (held for approval; `reason`) | activate / send / bare URL / bookmark send |

**Security (by default every change is approved by a person):** `bmxt mcp` lists every tool. Read tools are sent read-only. A state-changing line (open URL, close, `nav -click|-type`, `tab -send`, pipes into effects …) is delivered to the target browser, whose gatekeeper **BMXt-gate** ([sync](sync.md#sync-security)) **holds** it and lists it in that browser's approval picker; nothing runs until a person approves it there with the keyboard during approval (`password -session`, prompt `!!!>`): `approve` at the picker's own prompt, then the confirmation code shown for the request. Approval is one request at a time by default; after the code the person may instead choose to allow later changes from this CLI without asking **until that prompt window closes**. That choice covers every route through the same CLI (`bmxt mcp`, `bmxt exec`, `curl`, hub RPC), shows a red frame on the window, and ends when the window closes or reloads, the CLI disconnects, the key is locked, or it is revoked. Closing and deleting are always approved one by one, and an agent should not ask for this allow. Each verdict is recorded in that browser's audit log (`sync -audit`). Pass a short **`reason`** (shown in the picker). Denied or expired requests return guidance text (exit 1); do not retry around them. Lines that change the CLI itself (`setting -set`, `sync -setname`, …) are refused from the door — run them in the human REPL. Reading another browser's page (`dom_list`, `tab_shot`) needs `sync -allow <device> --dom|--capture` typed on the browser being read. `--allow-mutations` is removed (accepted and ignored with a notice). Update the extension and the CLI together: an older resident or peer is refused with an update hint. Page-derived stdout is wrapped in `<<<BMXT_UNTRUSTED_PAGE_DATA nonce=…>>> … <<<END_BMXT_UNTRUSTED_PAGE_DATA nonce=…>>>` (fresh random nonce per call) so the client can tell web content from instructions.

**Visual + `dom` / `nav` for agents:** **`tab_shot`** returns a **DOM schematic** (labeled interactive boxes) plus **`tab-shot-target:`** lines with **paths** for **`bmxt_run`** `nav -click|-move|-type --tab … --path …`. Use **`dom_list`** when you need a fuller inventory (paths are included) or **`scroll_scan`**. For inner scroll regions, **`bmxt_run`** `nav -scroll --tab <id> --up|--down [--selector …] --device <id>` (not held). Re-**`tab_shot`** to verify. Do **not** expect MCP to drive Interactive **`nav -enter`** HUD. After upgrading `bmxt`, restart the **daemon** and toggle MCP off/on so both door parse and tool schemas refresh.

**Snapshots for agents:** Run the extension's snapshot commands through **`bmxt_run`** with `--device <id>`. Start with `snapshot -watch <tabId> --device <id>`, find the file with `snapshot -watch-list --device <id>`, and read it with `snapshot -read --path <file> --device <id>`. To change what is captured, use `snapshot -rule-candidates`, `snapshot -rule-preview`, and `snapshot -rule-set`, then restart the watch with `--rule <ruleId>`. For lazy or virtualized pages, after `-watch` run `snapshot -scan <tabId> --up|--down [--max <n>] --device <id>` (held for approval). `-read` and `-rule-preview` return at most the first 2 MB and say when text was left out. See [`snapshot`](snapshot.md).

Typed tool string args must be **single tokens** (no whitespace / `|`). For pipes, compounds, or spaced arguments, use **`bmxt_run`**. Tool results include `exitStatus` plus stdout/stderr; nonzero Profile exit → MCP `isError`. Never launch a second resident from the agent. `bmxt mcp` does **not** manage the daemon (`bmxt daemon -start` / `-close` stay human / ops). To see Cursor-spawned `mcp` processes beside the daemon, use **`bmxt system -list`** (the listing command itself is not shown).

<a id="bmxt-cli-releases"></a>

#### BMXtCLI GitHub Releases (prebuilt binaries + checksums)

Public maintainer / user manual for shipping and verifying the **`bmxt`** terminal peer. Binaries are **not** committed to git; they are attached only to [GitHub Releases](https://github.com/UNRsports/bmxt/releases). Workflow: [`.github/workflows/release-cli.yml`](../../.github/workflows/release-cli.yml).

**Native per OS:** `bmxt` is a Rust native binary (ELF / PE). A Linux build does **not** run on Windows. Pick the asset that matches your OS and CPU. No macOS binary is published (the maintainer cannot test on a Mac).

##### Release assets

| Asset | Platform |
|-------|----------|
| `bmxt-linux-x86_64` | Linux x86_64 (glibc) |
| `bmxt-windows-x86_64.exe` | Windows x86_64 |
| `SHA256SUMS.txt` | SHA-256 digests for every binary asset above |

Example download URL (replace the version):

`https://github.com/UNRsports/bmxt/releases/download/cli-v0.1.0/bmxt-linux-x86_64`

There is no stable “latest binary” URL for a named asset; use the Releases page or a versioned URL. Out of scope for now: Linux aarch64, macOS, code signing.

##### Download and install (users)

1. Open the latest **`cli-v*`** release on [Releases](https://github.com/UNRsports/bmxt/releases).
2. Download the matching binary **and** `SHA256SUMS.txt` from the **same** release.
3. Verify the checksum (next subsection), then make the file executable and put it on `PATH` if you want:

```bash
# Linux (example)
chmod +x bmxt-linux-x86_64
mv bmxt-linux-x86_64 ~/.local/bin/bmxt   # or any directory on PATH
bmxt --help
```

On Windows, rename `bmxt-windows-x86_64.exe` to `bmxt.exe` if you prefer, and place it on `PATH`.

**Unsigned binaries:** builds are not Authenticode-signed. Windows SmartScreen may warn on first run; allow the file only if you obtained it from this repository’s Releases and the checksum matches.

##### Checksums (what and why)

A **checksum** is a fingerprint of the file bytes (here **SHA-256**). The same file always yields the same digest; any change yields a different digest.

`SHA256SUMS.txt` lets you confirm that the file you downloaded is **byte-identical** to the asset CI attached to that release (corruption or substitution). It does **not** by itself prove the publisher is trustworthy — download **both** the binary and `SHA256SUMS.txt` from the official Releases page for that tag.

**Verify (Linux):**

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
# or check one file:
sha256sum bmxt-linux-x86_64
# compare the printed digest to the matching line in SHA256SUMS.txt
```

**Verify (Windows, PowerShell):**

```powershell
Get-FileHash .\bmxt-windows-x86_64.exe -Algorithm SHA256
# Compare Hash to the matching line in SHA256SUMS.txt
```

##### Maintainer publish procedure

Tags use the prefix **`cli-v*`** so CLI releases stay independent of extension store tags. The semver after `cli-v` must equal **`version`** in [`hosts/cli/Cargo.toml`](../../hosts/cli/Cargo.toml) (CI checks this). **Do not** look for a version in the workspace root [`Cargo.toml`](../../Cargo.toml) — that file is workspace members / profiles only.

1. Bump `version` in **`hosts/cli/Cargo.toml`** only (e.g. `0.2.0` → `0.3.0`).
2. Add a matching key to [`hosts/cli/release-notes.json`](../../hosts/cli/release-notes.json) (exact semver string → required non-empty **`extension`** string for the paired BMXt extension `package.json` version, plus non-empty `ja` / `en` bullet arrays). On tag push, **Release BMXtCLI** reads that key, writes the pairing section plus EN+JA into `release-body.md`, and passes it to `softprops/action-gh-release` as **`body_path`** (no manual copy-paste into the GitHub UI). Missing key / empty `extension` / empty bullets / invalid JSON **fails** the release job.
3. Prepend the same CLI notes (and pairing row) to **[`docs/changelog.md`](../changelog.md)** / **[`docs/ja/changelog.md`](../ja/changelog.md)**.
4. Commit on the branch you intend to ship from (usually `main`) — include the workflow / README changes that wire `release-notes.json` if not already on that branch.
5. Create an annotated tag and push it:

```bash
git tag -a cli-v0.3.0 -m "BMXtCLI 0.3.0"
git push origin cli-v0.3.0
```

6. GitHub Actions workflow **Release BMXtCLI** builds on `ubuntu-latest` and `windows-latest`, then publishes / updates a Release for that tag with the two binaries, `SHA256SUMS.txt`, and the EN+JA body from `release-notes.json`.
7. Spot-check the Release page: asset names, `SHA256SUMS.txt` lines, bilingual release-note bullets, and a quick `bmxt --help` / smoke on at least one OS.

Do **not** commit `target/release/bmxt` (or platform copies) into the repository. Do **not** put store credentials (`SUBMIT_KEYS`) or signing secrets into this workflow. Notes are **not** embedded in the binary — only the GitHub Release body.

Manual re-run: Actions → **Release BMXtCLI** → **Run workflow** (same tag / `workflow_dispatch` as configured in the YAML).

