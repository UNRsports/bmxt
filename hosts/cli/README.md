# hosts/cli — BMXt terminal peer

> **English** first · **[日本語](#japanese)** below.

Rust-only Family peer that talks to the browser extension over **WebRTC DataChannel** (same bus as todo §6c / §10). No native messaging.

## Build

Requires a C toolchain (`gcc` / `cc`) for the `webrtc` → `ring` dependency.

```bash
# from repo root
cargo build -p bmxt-cli
# release binary:
cargo build --release -p bmxt-cli
# → target/release/bmxt
```

Tests (no WebRTC):

```bash
cargo test -p bmxt-cli
cargo test -p bmxt-ui-settings
cargo test -p bmxt-family -p bmxt-sync-wire
```

`cargo test -p bmxt-cli` is also run by `pnpm run verify`. Unit tests for `/v1/hub/rpc` and `/v1/exec` talk to a fake door on `127.0.0.1:0`. They do not bind the resident port `17653`. Storage-bridge and snapshot-file tests use a temporary config directory and a fake peer browser on an empty hub. Live WebRTC peers stay in the family-mesh e2e, which needs a free `:17653`.

## Config

`~/.config/bmxt/config.json` — device id, display name (`terminal@…`), password **`vault`** (Family key encrypted with Argon2id → AES-256-GCM, todo §36; no plain seed), optional **`handshakeDelivery`** (`code`|`file`) and **`handshakeTicketDir`**. Written owner-only (Unix **0600**, config dir **0700**; looser files are tightened on load).  
`~/.config/bmxt/door-token` — local door token for CLI-only routes (see **Door security**).  
Command history: `~/.config/bmxt/history`.  
`~/.config/bmxt/bridge/<chrome|brave|firefox>/bmxt-ui-settings/` — CLI bridge mirror of a browser's settings and snapshots (feature `file_transfer`).  
`~/.config/bmxt/open-cache/<browser>/snapshots/` — staged copies for `snapshot --open-file`.

## Door security

The door on `127.0.0.1:17653` is reachable by any web page in a browser and by other local users, so it is split into route classes:

- **Extension routes** (`/`, `GET /v1/hello`, `POST /v1/handshake/offer`): protected by the Family seal. CORS allows only `chrome-extension://` / `moz-extension://` origins; `http(s)://` page origins get **403**.
- **Setup routes** (`GET /setup`, `/setup/app.js`, `/setup/app.css`, `POST /v1/setup/claim`, `POST /v1/setup/claim/{claimId}`): **404** unless `bmxt setup` has a setup window open. The page is static (strict CSP, `no-store`); the claim API requires an extension `Origin`, a valid one-time token, and terminal approval of the 6-digit code.
- **CLI routes** (`POST /v1/exec`, `POST /v1/hub/rpc`, `POST /v1/daemon/shutdown`): require `Authorization: Bearer <door-token>`. Missing / wrong token → **401**; any `Origin` header → **403**. `bmxt exec`, `bmxt mcp`, the attached REPL and `daemon -close` send the token automatically.
- **All routes:** `Host` must be `127.0.0.1:17653` or `localhost:17653` (DNS rebinding guard).

The door owner creates the token on first start (Unix **0600**; Windows inherits the per-user `%APPDATA%` ACL). It has no expiry; to rotate it, delete `door-token` and restart the daemon / REPL. If an older `bmxt` client gets **401**, update it to the resident's version (or restart the daemon with the CLI you use). Contract: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) (**Door security**).

Outbound sync tickets (`sync -setup` invite · `sync -offer` / `-accept` answer): on first use the CLI asks **code vs file**; file mode confirms a directory and remembers it. Change later with `setting -set handshake-delivery …` / `setting -set handshake-ticket-dir …` (or `handshake-delivery ask` to be prompted again).

**UI settings (BMXtCLI):** `~/.config/bmxt/bmxt-cli-ui-settings/settings.json`  
(extension export–compatible v2 layout; independent of `chrome.storage` / FSA). Override directory with `BMXT_CLI_UI_SETTINGS_DIR`. Locale priority: **committed `settings.locale` → env (`LANG` / `LC_*`) → `en`**.

### `setting` on CLI

Same grammar as the extension (`bmxt-core`):

- `setting -list` — print committed (or draft) scalar fields
- `setting -set <key> <value>` — validate and **save immediately** (same as extension): `locale` · `edit-picker` · `ime-candidate-help` · **`prompt-fire`** (default **off**) · `search-legend` · `log-level` (stored only) · … · Tab completes keys/values. **`setting -set prompt-fire on|off`** toggles typing particles on the prompt row / overlays below only (terminal history above stays as-is; no full-screen canvas). Leftover `hostUiMode` / `extraKeysMode` in an older `settings.json` are ignored on load.
- `setting -save` / `setting -cancel` — commit draft to disk / discard
- `setting -list | picker` — **not supported** on CLI (use `-set`/`-save` or the browser window)
- `setting -log-export` — browser window only; the REPL points to the extension

## Setup wizard (`bmxt setup`, todo §33)

Recommended on first use. Also `setup` inside the REPL (reuses its connection host). Hub/spoke TUI: language (日本語 / English; saved as the CLI UI locale) → Family → connection host → browser extension (open `http://127.0.0.1:17653/setup#c=…` in a browser with BMXt, compare the 6-digit code, approve with `y`) → settings push (**overwrites all browser UI settings**; previous settings are backed up in the extension) → optional autostart / Cursor MCP / answer file. `bmxt setup --answers ~/.config/bmxt/setup-answers.json` preselects choices. If the setup page cannot be used, press `f` on the browser-extension screen to join with an invite code (`w` writes an owner-only invite file; no settings push on this path). **Add a browser** (hub item; the hub starts there when the CLI already has a Family) joins more browsers one by one — same page + 6-digit code, then a per-browser choice to push settings right away; `a` adds another, also from the final screen. Autostart can be left unchanged, registered, or removed. In the extension, `setting -restore-setup` restores the settings from before the push. Envelope v2 only — update the CLI and the extension together. Contract: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) (**Setup wizard**).

## Quick start (same PC · host ICE)

1. Install / open **BMXt extension** and keep the **prompt window** open (peer host).
2. Join the **same Family** on CLI and each browser (`sync -setup` / `sync -pair`).
3. **Preferred resident:** `bmxt daemon -start` (door + WebRTC). Then open `bmxt` / `bmxt repl` — the REPL **attaches as an Interactive controller** (local TUI / `| picker`; peer I/O via `POST /v1/hub/rpc`). Open each BMXt prompt in the browser for Family-authenticated **auto-reconnect** to the daemon door.
4. **Legacy direct start (no daemon):** `bmxt` or `bmxt repl` → when Family is joined, CLI opens a **localhost HTTP listener** on `http://127.0.0.1:17653/` (loopback only, Family-authenticated).
5. **Fallback handshake** (clipboard / file; no daemon / legacy resident only): `sync -offer` / `sync -accept` (Enter/`:pick`), or `bmxt sync-connect [--offer]`. Prefer ticket files under `~/.config/bmxt/`. While attached to a daemon, REPL handshake is refused.
6. With Family joined (or daemon-attached) the prompt is **`BMXt>`**. Unjoined Family uses `BMXt*>`. Extra browsers mesh automatically after the first CLI link on the door owner.
7. **Compat (§29):** door hello + bus `peer_announce` exchange `wireProtocol` + closed `features` (product semver is diagnostics only). Mismatch → **warn only**; connection continues. See `sync -status` / `aboutbmxt -system` and `_context/cli-peer/CONTRACT.md`.
8. Connection events print as normal log lines; while `BMXt>` is waiting, logs are queued and drained above the prompt so the caret redraws afterward.
9. REPL uses the **same command grammar as the extension** (via `bmxt-core`), with a main-screen line editor (crossterm; not rustyline):
   - **↑↓** command history · **Ctrl+R** reverse incremental history search (extension parity: type to filter · Ctrl+R/↓ older · ↑ newer · Enter accepts into the prompt without running · Esc cancels) · **grey remainder hint** when the menu is closed (visual only; **Right** does **not** apply — caret move only, same as extension)
   - **Tab** opens a candidate **overlay** (empty line → all first tokens). **Typing a non-empty partial token at EOL** also auto-opens when there are matches (CLI-only; e.g. `nav en` → `-enter`). Empty typed stays Tab-only. **↑↓** / **Tab** move · **Enter** rewrites that same base line and may offer the next tier (does **not** run) · **Esc** or **↑** at top dismisses until Tab · **substring** match (from 1 char; prefix hits ranked first) · replace span **reverse-video**
   - Prompt **Enter** (menu closed) runs the line
   - Tab after `-list` offers `| picker`…; after a typed `|`, Tab completes `picker` / `close` / …
   - `tab -list` · `tab -list -url --peers` · `tab -list --peers | picker` (picker assembles `tab -activate … --device …` [+`--focus` after y/N]; ↑↓ `/` Enter; stays open until q/Esc; live `tabs_changed`)
   - `tab -activate <tabId> --device <id> [--focus]` (oneshot; `--focus` brings the peer browser window forward)
   - `tab -shot --device <id> --tab <n> [--quality <0-100>]` (DOM schematic JPEG + `tab-shot-target:` path inventory; MCP tool `tab_shot` returns an image ContentBlock)
   - `history -list --device <id>` (oneshot list) · `history -list --device | picker` (number-pick **source** peer, then URL picker; same for `bookmark` / `tab` / `search -list`)
   - `aboutbmxt` / `aboutbmxt -system` (welcome URL · CLI self-diag + peer `probe_capabilities`)
   - Shared grammar: oneshot `dom -list --device <id> --tab <n> […]` (optional `--scroll-scan` / `--scroll-step-vh` / `--scroll-max` / `--scroll-stable` for lazy-load observe; DOM paths are included by default). **CLI-only Interactive:** `dom -wizard` / `nav -enter` (ratatui peer→tab pickers under `hosts/cli/src/picker/`; wizard assembles the typed `dom -list` line)
   - Discrete path ops (shared grammar · NonInteractive / MCP): `nav -click|-move|-type --tab <n> --path <dotted> [--device <id>]` (`-type` needs `--text`)
   - `nav -scroll --tab <n> --up|--down [--selector <selector>] [--step <vh>] --device <id>` (scrolls a page region; not held for approval)
   - `snapshot -save|-watch|-unwatch|-watch-list|-scan|-read|-rule-* … --device <id>` runs on a connected browser (`-rule-pick` is extension-only; `--device` may be omitted when one browser is connected)
   - `snapshot --open-file --store bridge --path <path>` opens a bridge snapshot (the REPL uses the OS default app; `bmxt exec` prints the Markdown). Inbound `search_query` searches bridge snapshots, and CLI search results show where each hit lives
   - `nav -enter` (Interactive HUD: peer→tab pickers → arrows=24px free-move · Alt+arrows=72px · Enter=`click` · **keeps terminal focus**; avoid Shift+arrows — terminal scrollback) · `nav -exit`
   - After replacing the `bmxt` binary, restart **`bmxt daemon`** (or legacy resident) so door parse picks up new flags
   - URL picker: Space-mark URLs → Enter → **Tab**-mark one or more **destination** peers → Enter open (source ≠ destination OK). Typed: `tab -send <id> …` / `bookmark -send <id> --open|--save|--both …`
   - **`quit` / `exit`** ends the `bmxt` process (peer drop while the REPL stays up only prints a “listener keeps running” notice)
   - `sync -setup` · `sync -pair [invite]` · `sync -status` · `sync -members` · `sync -ping <deviceId>`
   - First peer: `sync -offer` / `sync -accept` (or `bmxt sync-connect`); extra peers join via mesh
   - `https://example.com` (open on a connected peer) · `help` · `quit`
   - `setting -list` · `setting -set locale en` · `setting -save`
   - Alias: bare `ping` → `sync -ping` against the first connected peer

## Layout

| Path | Role |
|------|------|
| `hosts/cli` | `bmxt` binary (this package) |
| `shared/crates/bmxt-family` | Family auth (sealed envelope) / invite / `bmxt-rtc1.` |
| `shared/crates/bmxt-sync-wire` | `SyncBusCommand` |
| `shared/crates/bmxt-peer-rtc` | Native WebRTC (host ICE) |
| `shared/crates/bmxt-core` | Shared command grammar (`default-features = false` for CLI) |
| `shared/crates/bmxt-ui-settings` | CLI `settings.json` v2 load/save/normalize; CLI bridge path jail and atomic writes |

Contract: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md). Product checklist: `_context/todo.md` §10 / §12–§14 / §21. Overview: [Terminal CLI peer](../../docs/commands/cli.md#terminal-cli-peer).

## Release notes (GitHub `cli-v*`)

Source of truth for the GitHub Release body: [`release-notes.json`](release-notes.json).

```json
{
  "0.3.0": {
    "extension": "0.96.0",
    "ja": ["箇条書き1", "箇条書き2"],
    "en": ["Bullet 1", "Bullet 2"]
  }
}
```

Keys must match `version` in `Cargo.toml` (and the semver after `cli-v` on the tag). **`extension`** is the paired BMXt extension version (`package.json` / store) published or verified with this CLI. On `cli-v*` tag push, workflow **Release BMXtCLI** reads that key and writes the pairing line plus EN+JA bullets into the Release body (`body_path`). Missing key / empty `extension` / empty bullets / invalid JSON fails the release job. Not embedded in the binary. Accumulated history: **[`docs/changelog.md`](../../docs/changelog.md)**.

## POSIX I/O + `bmxt exec` (todo §13 / §14)

Same **BMXt POSIX Profile** as the extension: stdout = results, stderr = diagnostics, exit = `0` / `1` / `2` / `127` (completion buffer). REPL is **Interactive**; `exec` is **NonInteractive** (no ask / zenity / `| picker`).

```bash
# Terminal A — resident (Family joined → door on :17653)
bmxt

# Terminal B — oneshot (LLM / scripts)
bmxt exec -- 'sync -status'
bmxt exec -- 'tab -list --peers'
bmxt exec -- 'tab -send <deviceId> https://example.com --group MyGroup'
bmxt exec -- 'dom -list --device <id> --tab <n> --html --scroll-scan'
bmxt exec -- 'nav -click --device <id> --tab <n> --path 0.1.2'
bmxt exec -- 'help'          # local grammar; no peer required once door is up
# no resident → stderr + exit 1 (does not hang)
# `--close` on CLI is skipped (no local browser tabs); remote open still runs
```

IPC: `POST http://127.0.0.1:17653/v1/exec` with `{ "line": "…" }` → `{ stdout, stderr, exitStatus }`. Requires `Authorization: Bearer <door-token>` (see **Door security**); `bmxt exec` adds it automatically.

**Agents (Gemini CLI, etc.):** `bmxt exec` is a **CLI subcommand** (new process → HTTP POST), **not** the shell builtin `exec` and **not** an attach to the resident TTY. Use your normal shell tool with the full argv above. See [Using BMXtCLI with an LLM](../../docs/commands/cli.md#bmxt-cli-llm).

## Daemon (todo §21)

### Roles (CLI ↔ daemon)

| Role | What it is | Door / WebRTC | Peer access |
|------|------------|---------------|-------------|
| **Daemon** | Preferred **connection host** (`bmxt daemon -start`) | Owns `:17653` + Family hub | Extensions auto-reconnect here |
| **REPL (daemon up)** | **Interactive controller** (`bmxt` / `bmxt repl`) | Does **not** bind; no local hub | Local TUI / `| picker`; peer I/O via `POST /v1/hub/rpc` |
| **REPL (no daemon)** | Legacy collocated host | Binds door when Family joined | Same process holds tunnels |
| **`exec` / `mcp`** | NonInteractive clients | Neither | `POST /v1/exec` only (no `| picker`) |

`quit` on an attached REPL stops **only** that front — daemon and browser tunnels keep running. Clap top-level is host modes (`daemon` / `exec` / `mcp` / …); grammar lines use the REPL or `bmxt exec -- '…'`. Contract: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) (CLI ↔ daemon roles).

### Commands

```bash
bmxt daemon -start    # requires Family + password (terminal); writes ~/.config/bmxt/daemon.pid
bmxt system -list     # daemon status + all local bmxt processes (mcp / …)
bmxt                  # Interactive controller attach (when daemon is up)
bmxt exec -- 'sync -status'
bmxt mcp              # MCP client of the daemon door
bmxt system -close <pid>   # stop a listed BMXt process only
bmxt daemon -close         # stop the pid-file daemon
```

While the daemon pid is alive, `bmxt` / `bmxt repl` will **not** bind `:17653` and will **not** create a local WebRTC hub — they **attach as an Interactive controller** (pickers locally; peer I/O via `POST /v1/hub/rpc`). `bmxt exec` / `bmxt mcp` stay on `POST /v1/exec`. `quit` does not stop the daemon. Legacy REPL-resident door still works when no daemon is running.

**OS support:** Linux / macOS / Windows. Daemon `-close` prefers loopback `POST /v1/daemon/shutdown` (same on all OS); force-kill is a fallback only. Process inventory / stop-by-pid: `bmxt system -list` / `-close <pid>`.

## MCP (`bmxt mcp`)

Stdio **MCP facade** over the same door (`POST /v1/exec`). Implementation: `hosts/cli/src/mcp/` · official `rmcp` SDK. Contract: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md) (MCP section).

```bash
# Terminal A — resident (daemon preferred; or legacy `bmxt`)
bmxt daemon -start
# or: bmxt

# MCP client (Cursor / Claude Desktop / Inspector) launches:
bmxt mcp
# → JSON-RPC on stdio; each tools/call → POST /v1/exec on the resident
```

| Tool (examples) | Role |
|-----------------|------|
| `bmxt_run` | Escape hatch — raw grammar line (use for `nav -click\|-move\|-type\|-scroll`, `snapshot …`, pipes, spaced args) |
| `bmxt_help` / `sync_status` / `sync_members` / `setting_list` | Read-only local / status |
| `tab_list` / `bookmark_list` / `history_list` / `search_list` / `dom_list` | Read-only peer lists (`dom_list` includes DOM paths by default and supports **`scroll_scan`** → `--scroll-scan`) |
| `tab_shot` | Read (image) — `tab -shot --device --tab` → DOM schematic JPEG as MCP **image** ContentBlock (+ meta / `tab-shot-target:` paths) |
| `tab_activate` / `tab_send` / `open_url` / `bookmark_send` | Mutating peer actions — held until a person approves on the receiving browser; take `reason` |

**Visual + `dom` / `nav` for agents:** **`tab_shot`** returns a **DOM schematic** (labeled interactive boxes; not a photographic pixel screenshot) plus **`tab-shot-target:`** lines with **paths** for **`bmxt_run`** `nav -click|-move|-type --tab … --path …`. Use **`dom_list`** when you need a fuller inventory (paths are included) or **`scroll_scan`**. For inner scroll regions, **`bmxt_run`** `nav -scroll --tab <id> --up|--down [--selector …] --device <id>` (not held). Re-**`tab_shot`** to verify. Do **not** expect MCP to drive Interactive **`nav -enter`** HUD. After upgrading `bmxt`, restart the **daemon** and toggle MCP off/on so door parse and tool schemas refresh.

**Snapshots for agents:** Run the extension's snapshot commands through **`bmxt_run`** with `--device <id>`. Start with `snapshot -watch <tabId> --device <id>`, find the file with `snapshot -watch-list --device <id>`, and read it with `snapshot -read --path <file> --device <id>`. To change what is captured, use `snapshot -rule-candidates`, `snapshot -rule-preview`, and `snapshot -rule-set`, then restart the watch with `--rule <ruleId>`. For lazy or virtualized pages, after `-watch` run `snapshot -scan <tabId> --up|--down [--max <n>] --device <id>` (held for approval).

**Google Search (soft):** do **not** open SERP URLs (`google.*/search?q=…`) via `open_url` / `tab_send` / `bmxt_run`. Reuse or open only the homepage, then **`dom_list` → `nav -type` → `nav -click`**.

**Security (by default every change is approved by a person):** `bmxt mcp` lists every tool. Read tools are sent read-only. A state-changing line (open URL, close, `nav -click|-type`, `tab -send`, pipes into effects …) is delivered to the target browser, which **holds** it and opens an approval picker next to its prompt; nothing runs until a person there types `approve` and the confirmation code shown for that request. Approval is one request at a time by default; after the code the person may instead choose to allow later changes from this CLI without asking **until that prompt window closes**. That choice covers every route through the same CLI (`bmxt mcp`, `bmxt exec`, `curl`, hub RPC), shows a red frame on the window, and ends when the window closes or reloads, the CLI disconnects, the key is locked, or it is revoked. Closing and deleting are always approved one by one, and an agent should not ask for this allow. Pass a short **`reason`** (shown with the request). Denied or expired requests return guidance text (exit 1); do not retry around them. Lines that change the CLI itself (`setting -set`, `sync -setname`, …) are refused from the door — run them in the human REPL. Reading another browser's page (`dom_list`, `tab_shot`) needs `sync -allow <device> --dom|--capture` typed on the browser being read. `--allow-mutations` is removed (accepted and ignored with a notice). Update the extension and the CLI together: an older resident or peer is refused with an update hint. Page-derived stdout is wrapped in `<<<BMXT_UNTRUSTED_PAGE_DATA nonce=…>>> … <<<END_BMXT_UNTRUSTED_PAGE_DATA nonce=…>>>` (fresh random nonce per call) so the client can tell web content from instructions.

Do **not** start a second `bmxt` / `bmxt repl` from the agent. `bmxt mcp` does **not** bind `:17653`.

Example MCP config:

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

## Out of scope (this host)

- Painting `nav` / `dom` page overlays **inside the terminal** (peer overlay remote-control via `nav -enter` / `dom_*` RPC is in scope — todo §17)
- `setting -list | picker` picker / FSA / direct `chrome.storage` access (the extension pushes its mirror to the CLI bridge)
- Native messaging / CDP / Playwright
- Public STUN/TURN on the default path
- Replacing the extension’s in-page `RTCPeerConnection`
- True incremental chunk delivery over exec IPC (buffered oneshot only)

---

<a id="japanese"></a>

# hosts/cli — BMXt 端末 peer

拡張と同じ **WebRTC DataChannel**（todo §6c / §10 のバス）でつながる Rust 専用 Family peer。ネイティブメッセージングは使わない。

## ビルド

`webrtc` → `ring` 依存のため C ツールチェーン（`gcc` / `cc`）が必要。

```bash
# リポジトリルートから
cargo build -p bmxt-cli
# リリース:
cargo build --release -p bmxt-cli
# → target/release/bmxt
```

テスト（WebRTC なし）:

```bash
cargo test -p bmxt-cli
cargo test -p bmxt-ui-settings
cargo test -p bmxt-family -p bmxt-sync-wire
```

`cargo test -p bmxt-cli` は `pnpm run verify` でも実行される。`/v1/hub/rpc` と `/v1/exec` の単体テストは `127.0.0.1:0` の偽 door に接続し、常駐ポート `17653` は bind しない。storage bridge と snapshot file のテストは一時の設定ディレクトリと、空ハブに記録した偽の peer browser を使う。生きた WebRTC peer は family-mesh e2e に任せ、そちらは空いている `:17653` が必要。

## 設定

`~/.config/bmxt/config.json` — device id · 表示名（`terminal@…`）· パスワード **`vault`**（Family 鍵を Argon2id → AES-256-GCM で暗号化。todo §36。平文のシードは持たない）· 任意の **`handshakeDelivery`**（`code`|`file`）と **`handshakeTicketDir`**。所有者のみ読み書き可能な状態で保存する（Unix は **0600**、config ディレクトリは **0700**。権限が緩い既存ファイルは読み込み時に直す）。  
`~/.config/bmxt/door-token` — CLI 専用経路のためのローカル door トークン（**door のセキュリティ**を参照）。  
コマンド履歴: `~/.config/bmxt/history`。  
`~/.config/bmxt/bridge/<chrome|brave|firefox>/bmxt-ui-settings/` — ブラウザの設定と snapshot の CLI bridge ミラー（feature `file_transfer`）。  
`~/.config/bmxt/open-cache/<browser>/snapshots/` — `snapshot --open-file` 用に配置する写し。

## door のセキュリティ

`127.0.0.1:17653` の door には、ブラウザで開いた任意の Web ページや同じ PC の他のユーザーも到達できる。そのため経路を種類ごとに分けている。

- **拡張機能用の経路**（`/`、`GET /v1/hello`、`POST /v1/handshake/offer`）: Family の鍵による暗号化で保護する。CORS は `chrome-extension://` / `moz-extension://` のオリジンだけを許可し、`http(s)://` のページからは **403**。
- **セットアップ用の経路**（`GET /setup`、`/setup/app.js`、`/setup/app.css`、`POST /v1/setup/claim`、`POST /v1/setup/claim/{claimId}`）: `bmxt setup` の受付中以外は **404**。ページは静的（厳格な CSP、`no-store`）。引き換え API は拡張機能の `Origin`、有効な 1 回限りの券、端末での 6 桁コード承認が必要。
- **CLI 専用の経路**（`POST /v1/exec`、`POST /v1/hub/rpc`、`POST /v1/daemon/shutdown`）: `Authorization: Bearer <door-token>` が必須。トークンが無いか違えば **401**、`Origin` ヘッダーがあれば **403**。`bmxt exec`、`bmxt mcp`、attach した REPL、`daemon -close` は自動でトークンを送る。
- **全経路:** `Host` は `127.0.0.1:17653` または `localhost:17653` に限る（DNS rebinding 対策）。

トークンは door の所有者が初回起動時に作る（Unix は **0600**。Windows はユーザーごとの `%APPDATA%` の ACL を引き継ぐ）。有効期限は無い。作り直すときは `door-token` を削除して daemon / REPL を再起動する。古い `bmxt` クライアントが **401** を受けたら、常駐側と同じバージョンに更新する（または使用中の CLI で daemon を再起動する）。契約: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md)（**Door security**）。

送信チケット（`sync -setup` 招待 · `sync -offer` / `-accept` の answer）: 初回は **コード表示かファイル保存か** を尋ね、ファイル時は保存先を確認して記憶する。後から `setting -set handshake-delivery …` / `setting -set handshake-ticket-dir …`（再質問は `handshake-delivery ask`）。

**UI 設定（BMXtCLI）:** `~/.config/bmxt/bmxt-cli-ui-settings/settings.json`  
（拡張 export と同形の v2。`chrome.storage` / FSA とは独立）。ディレクトリ上書きは `BMXT_CLI_UI_SETTINGS_DIR`。locale 優先順: **committed `settings.locale` → env（`LANG` / `LC_*`）→ `en`**。

### CLI の `setting`

拡張と同じ文法（`bmxt-core`）:

- `setting -list` — committed（または下書き）スカラーを印刷
- `setting -set <key> <value>` — 検証して**即保存**（拡張と同じ）: `locale` · `edit-picker` · `ime-candidate-help` · **`prompt-fire`**（既定 **off**）· `search-legend` · `log-level`（保存のみ）· … · Tab でキー／値候補。**`setting -set prompt-fire on|off`** で打鍵粒子の ON/OFF（プロンプト行と直下オーバーレイのみ。上の端末ログはそのまま・全画面キャンバスなし）。古い `settings.json` に残る `hostUiMode` / `extraKeysMode` は読み込み時に無視する。
- `setting -save` / `setting -cancel` — ディスクへ保存 / 破棄
- `setting -list | picker` — **CLI 非対応**（`-set`/`-save` か拡張窓を使う）
- `setting -log-export` — ブラウザの窓専用。REPL は拡張機能での実行を案内する

## セットアップウィザード（`bmxt setup`、todo §33）

初回利用時に推奨。REPL 内の `setup` でも起動可（REPL の接続ホストを再利用）。ハブ／スポーク型 TUI: 言語（日本語 / English。CLI の UI 言語として保存）→ Family → 接続ホスト → ブラウザ拡張機能（BMXt が入ったブラウザで `http://127.0.0.1:17653/setup#c=…` を開き、6 桁の確認コードを照合して `y` で承認）→ 設定送信（**ブラウザ側の UI 設定をすべて上書き**。上書き前の設定は拡張内にバックアップ）→ 任意の自動起動 / Cursor MCP / 回答ファイル。`bmxt setup --answers ~/.config/bmxt/setup-answers.json` で選択を事前適用。セットアップページが使えない場合は、ブラウザ拡張機能の画面で `f` を押すと招待コードで参加できる（`w` で所有者のみ読める招待ファイル。この方法では設定送信なし）。「**ブラウザを追加**」（ハブの項目。Family 参加済みならカーソルはここから開始）で、ブラウザを 1 台ずつ追加できる（同じページと 6 桁コード → 承認直後にそのブラウザへ設定を送るか選択）。`a` でさらに追加、最終画面からも可。自動起動は「変更しない／登録／解除」を選べる。拡張機能の `setting -restore-setup` で送信前の設定に戻せる。envelope は v2 のみ — CLI と拡張機能を一緒に更新すること。契約: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md)（**Setup wizard**）。

## クイックスタート（同一 PC · host ICE）

1. **BMXt 拡張**を入れ、**プロンプト窓**を開いたままにする（peer 宿主）。
2. CLI と各ブラウザで **同じ Family** に参加（`sync -setup` / `sync -pair`）。
3. **推奨常駐:** `bmxt daemon -start`（door + WebRTC）。続けて `bmxt` / `bmxt repl` を開くと REPL は **Interactive コントローラとして attach**（本地 TUI / `| picker` · peer 操作は `POST /v1/hub/rpc`）。各ブラウザの BMXt プロンプトは daemon door へ Family 認証付き **自動再接続**。
4. **従来の直接起動（daemon なし）:** `bmxt` / `bmxt repl` → Family 参加済みなら **localhost HTTP 待ち受け** `http://127.0.0.1:17653/`（loopback のみ・Family 認証付き）。
5. **フォールバック握手**（コピペ／ファイル · daemon なし／従来常駐向け）: `sync -offer` / `sync -accept`（Enter / `:pick`）、または `bmxt sync-connect [--offer]`。daemon attach 中の REPL では handshake を拒否する。
6. Family 参加済み（または daemon attach）ならプロンプトは **`BMXt>`**。未参加時は `BMXt*>`。追加ブラウザは door 所有者経由の mesh で自動直結。
7. **互換（§29）:** door hello + bus `peer_announce` で `wireProtocol` と閉じた `features` を交換（製品セマンバーは診断表示のみ）。不一致は **警告のみ**で接続継続。`sync -status` / `aboutbmxt -system` · `_context/cli-peer/CONTRACT.md` 参照。
8. 接続イベントは通常のログ行として流す。`BMXt>` 待ち中はキュー経由でプロンプト上に出し、ログ後にプロンプトとキャレットを描き直す。
9. REPL は拡張と **同じコマンド文法**（`bmxt-core`）+ メイン画面の行編集（crossterm · rustyline 不使用）:
   - **↑↓** 履歴 · **Ctrl+R** 逆方向インクリメンタル履歴検索（拡張と同じ: 入力で絞込 · Ctrl+R/↓ で古い一致 · ↑ で新しい一致 · Enter でプロンプトへ挿入のみ · Esc で取消）· メニュー閉時の **灰色ヒント**（表示のみ。**Right は確定しない** · キャレット移動のみ＝拡張同期）
   - **Tab** で候補オーバーレイ（空行→第一全件 · ベース `BMXt>` は常に1行）。**CLI のみ:** 行末の非空部分トークン入力でも一致時に自動オープン。**↑↓** / **Tab** 移動 · **Enter** で同行列を書き換え＋次ティア再表示可（**実行しない**）· **Esc** / 先頭で **↑** で Tab まで抑制 · 部分一致（1文字から・先頭一致を上位） · 置換対象は反転
   - メニュー閉時の **Enter** で行を実行
   - `-list` 後の Tab で `| picker` 等、既に `|` を打った右辺では `picker` / `close` 等を補完
   - `tab -list` · `tab -list -url --peers` · `tab -list --peers | picker`（picker は `tab -activate … --device …` を組み立て [開始時 y/N で `--focus`]；↑↓ `/` Enter；q/Esc まで開いたまま；`tabs_changed` ライブ更新）
   - `tab -activate <tabId> --device <id> [--focus]`（ワンショット。`--focus` で peer ブラウザを前面化）
   - `tab -shot --device <id> --tab <n> [--quality <0-100>]`（DOM 模式図 JPEG + `tab-shot-target:` path inventory。MCP ツール `tab_shot` は image ContentBlock）
   - `history -list --device <id>`（ワンショット一覧）· `history -list --device | picker`（番号で**取得元**ピア選択→URL picker。`bookmark` / `tab` / `search -list` も同様）
   - `aboutbmxt` / `aboutbmxt -system`（welcome URL · CLI 自己診断 + peer `probe_capabilities`）
   - 共有文法: ワンショット `dom -list --device <id> --tab <n> …`（任意 `--scroll-scan` / `--scroll-step-vh` / `--scroll-max` / `--scroll-stable` で遅延ロード観察。DOM パスは既定で付く）。**CLI 専用 Interactive:** `dom -wizard` / `nav -enter`（ratatui peer→tab picker · `hosts/cli/src/picker/`；wizard は型付き `dom -list` 行を組み立てる）
   - 離散 path ops（共有文法 · NonInteractive / MCP）: `nav -click|-move|-type --tab <n> --path <dotted> [--device <id>]`（`-type` は `--text` 必須）
   - `nav -scroll --tab <n> --up|--down [--selector <selector>] [--step <vh>] --device <id>`（ページ領域をスクロール。承認待ちなし）
   - `snapshot -save|-watch|-unwatch|-watch-list|-scan|-read|-rule-* … --device <id>` は接続中のブラウザで実行（`-rule-pick` は拡張専用。接続中のブラウザが 1 台なら `--device` を省ける）
   - `snapshot --open-file --store bridge --path <path>` は bridge の snapshot を開く（REPL は OS の既定アプリ、`bmxt exec` は Markdown を表示）。inbound `search_query` は bridge の snapshot を検索し、CLI の検索結果は各ヒットの所在を示す
   - `nav -enter`（Interactive HUD: peer→tab picker → 矢印=24px 移動 · Alt+矢印=72px · Enter=`click` · **端末フォーカス維持** · Shift+矢印は端末スクロールのため非使用）· `nav -exit`
   - `bmxt` バイナリ差し替え後は **`bmxt daemon`**（または従来常駐）を再起動し、door parse に新フラグを載せる
   - URL picker: Space で URL マーク → Enter → **Tab** で**送信先**ピアを1台以上マーク → Enter で開く（取得元≠送信先可）。typed: `tab -send <id> …` / `bookmark -send <id> --open|--save|--both …`
   - **`quit` / `exit`** で `bmxt` プロセス終了（REPL 継続中のピア切断時のみ「待ち受け継続」案内）
   - `sync -setup` · `sync -pair [invite]` · `sync -status` · `sync -members` · `sync -ping <deviceId>`
   - 最初の peer: `sync -offer` / `sync -accept`（または `bmxt sync-connect`）。追加 peer はメッシュ
   - `https://example.com`（接続ピアで開く）· `help` · `quit`
   - `setting -list` · `setting -set locale en` · `setting -save`
   - 別名: 裸の `ping` → 先頭の接続ピアへ `sync -ping`

## 配置

| パス | 役割 |
|------|------|
| `hosts/cli` | `bmxt` バイナリ（本パッケージ） |
| `shared/crates/bmxt-family` | Family 認証（sealed envelope）/ 招待 / `bmxt-rtc1.` |
| `shared/crates/bmxt-sync-wire` | `SyncBusCommand` |
| `shared/crates/bmxt-peer-rtc` | ネイティブ WebRTC（host ICE） |
| `shared/crates/bmxt-core` | 共有コマンド文法（CLI は `default-features = false`） |
| `shared/crates/bmxt-ui-settings` | CLI `settings.json` v2 の load/save/normalize。CLI bridge のパス jail と原子的書き込み |

契約: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md)。製品チェックリスト: `_context/todo.md` §10 / §12–§14 / §21。概要: [端末 CLI peer](../../docs/ja/commands/cli.md#terminal-cli-peer-ja)。

## リリースノート（GitHub `cli-v*`）

GitHub Release 本文の SoT: [`release-notes.json`](release-notes.json)。

```json
{
  "0.3.0": {
    "extension": "0.96.0",
    "ja": ["箇条書き1", "箇条書き2"],
    "en": ["Bullet 1", "Bullet 2"]
  }
}
```

キーは `Cargo.toml` の `version`（およびタグ `cli-v` 直後の semver）と一致させる。**`extension`** は本 CLI と同時公開／同時検証した BMXt 拡張の版（`package.json` / ストア）。`cli-v*` タグ push 時、workflow **Release BMXtCLI** が該当キーを読み、対応版の行と EN+JA を Release body に書き込む（キー欠落・`extension` 空・箇条書き空・不正 JSON は job 失敗）。バイナリには埋め込まない。累積履歴: **[`docs/ja/changelog.md`](../../docs/ja/changelog.md)**。

## POSIX I/O + `bmxt exec`（todo §13 / §14）

拡張と同じ **BMXt POSIX Profile**（stdout=結果 · stderr=診断 · exit=`0`/`1`/`2`/`127` · 完了バッファ）。REPL は **Interactive**、`exec` は **NonInteractive**（ask / zenity / `| picker` 禁止）。

```bash
bmxt
bmxt exec -- 'sync -status'
bmxt exec -- 'tab -list --peers'
bmxt exec -- 'tab -send <deviceId> https://example.com --group MyGroup'
bmxt exec -- 'dom -list --device <id> --tab <n> --html --scroll-scan'
bmxt exec -- 'nav -click --device <id> --tab <n> --path 0.1.2'
```

IPC: `POST http://127.0.0.1:17653/v1/exec`（`Authorization: Bearer <door-token>` が必須。**door のセキュリティ**を参照。`bmxt exec` は自動で付ける）。CLI の `--close` はローカルタブがないため無視（相手側 open は実行）。

**エージェント（Gemini CLI 等）:** `bmxt exec` は **CLI サブコマンド**（新プロセス → HTTP POST）であり、**シェル組み込み `exec` でも常駐 TTY へのアタッチでもない**。通常のシェルツールで上記のフル argv を実行すること。[BMXtCLI を LLM で使う](../../docs/ja/commands/cli.md#bmxt-cli-llm-ja) を参照。

## Daemon（todo §21）

### 役割（CLI ↔ daemon）

| 役割 | 内容 | door / WebRTC | peer への到達 |
|------|------|---------------|---------------|
| **Daemon** | 推奨の **接続ホスト**（`bmxt daemon -start`） | `:17653` + Family hub を所有 | 拡張はここに自動再接続 |
| **REPL（daemon あり）** | **Interactive コントローラ**（`bmxt` / `bmxt repl`） | bind しない · 自前 hub なし | 本地 TUI / `| picker` · peer I/O は `POST /v1/hub/rpc` |
| **REPL（daemon なし）** | 従来の同居ホスト | Family 参加時に door を bind | 同一プロセスがトンネルを保持 |
| **`exec` / `mcp`** | NonInteractive クライアント | どちらも持たない | `POST /v1/exec` のみ（`| picker` 不可） |

attach 中 REPL の `quit` は **フロントだけ**終了し、daemon とブラウザトンネルは維持。clap トップレベルはホストモード（`daemon` / `exec` / `mcp` など）。文法行は REPL か `bmxt exec -- '…'`。契約: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md)（CLI ↔ daemon roles）。

### コマンド

```bash
bmxt daemon -start    # Family + パスワード（端末で入力）必須 · ~/.config/bmxt/daemon.pid
bmxt system -list     # daemon 状態 + ローカル bmxt プロセス（mcp など）
bmxt                  # daemon 生存時は Interactive コントローラ attach
bmxt exec -- 'sync -status'
bmxt mcp
bmxt system -close <pid>   # 一覧上の BMXt プロセスのみ停止
bmxt daemon -close         # pid ファイル上の daemon を停止
```

daemon pid 生存中は `bmxt` / `bmxt repl` は `:17653` を bind **せず**、自前 WebRTC hub も作らず **Interactive コントローラとして attach**する（ピッカーは本地 · peer I/O は `POST /v1/hub/rpc`）。`bmxt exec` / `bmxt mcp` は従来どおり `POST /v1/exec`。`quit` しても daemon は止まらない。daemon が無いときは従来どおり REPL 同居 door も可。

**OS:** Linux / macOS / Windows。daemon `-close` は先に loopback `POST /v1/daemon/shutdown`（OS 共通）。効かないときだけ強制終了。プロセス一覧／pid 停止は `bmxt system -list` / `-close <pid>`。

## MCP（`bmxt mcp`）

同じ door（`POST /v1/exec`）上の stdio **MCP ファサード**。実装: `hosts/cli/src/mcp/` · 公式 `rmcp`。契約: [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md)（MCP 節）。

```bash
# 端末 A — 常駐（daemon 推奨。従来は `bmxt`）
bmxt daemon -start
# または: bmxt

# MCP クライアント（Cursor / Claude Desktop / Inspector）が起動:
bmxt mcp
# → stdio 上の JSON-RPC。各 tools/call → 常駐へ POST /v1/exec
```

| ツール（例） | 役割 |
|--------------|------|
| `bmxt_run` | 退避口 — 生の文法行（`nav -click\|-move\|-type\|-scroll` · `snapshot …` · パイプ · 空白入り引数向け） |
| `bmxt_help` / `sync_status` / `sync_members` / `setting_list` | 読み取り（ローカル／状態） |
| `tab_list` / `bookmark_list` / `history_list` / `search_list` / `dom_list` | 読み取り（peer 一覧。`dom_list` は既定で DOM パス付き、**`scroll_scan`** → `--scroll-scan`） |
| `tab_shot` | 読み取り（画像）— `tab -shot --device --tab` → DOM 模式図 JPEG を MCP **image** ContentBlock（+ meta / `tab-shot-target:` path） |
| `tab_activate` / `tab_send` / `open_url` / `bookmark_send` | 変更（peer 操作）— 受信側ブラウザで人が承認するまで保留。`reason` を受け取る |

**エージェント向け視覚 + `dom` / `nav`:** **`tab_shot`** は操作要素の **DOM 模式図**（実画面の画素スクショではない）と **`tab-shot-target:`**（**path** 付き）を返す。その path で **`bmxt_run`** の `nav -click|-move|-type --tab … --path …` を実行する。より広い inventory（path 付き）や **`scroll_scan`** が必要なときだけ **`dom_list`** を使う。内側のスクロール領域には **`bmxt_run`** の `nav -scroll --tab <id> --up|--down [--selector …] --device <id>` を使う（承認待ちなし）。必要なら再 **`tab_shot`**。MCP から Interactive の **`nav -enter`** HUD は駆動しない。`bmxt` 更新後は **daemon** 再起動と MCP オフ→オンで door parse とツールスキーマを両方更新する。

**エージェント向け snapshot:** 拡張と同じ snapshot コマンドに `--device <id>` を付けて **`bmxt_run`** で実行する。`snapshot -watch <tabId> --device <id>` で監視を始め、`snapshot -watch-list --device <id>` でファイル名を調べ、`snapshot -read --path <file> --device <id>` で本文を読む。取得範囲を変えるときは `snapshot -rule-candidates` · `snapshot -rule-preview` · `snapshot -rule-set` を使い、`--rule <ruleId>` を付けて監視を始め直す。遅延読み込みや仮想化のあるページは、`-watch` のあと `snapshot -scan <tabId> --up|--down [--max <n>] --device <id>` を実行する（承認待ち）。

**Google 検索（ソフト）:** SERP URL（`google.*/search?q=…`）を `open_url` / `tab_send` / `bmxt_run` で直開きしない。ホームページ再利用／オープン後に **`dom_list` → `nav -type` → `nav -click`**。

**セキュリティ（既定では変更はすべて人が一件ずつ承認）:** `bmxt mcp` は全ツールを一覧に出す。読み取りツールは読み取り専用で送る。状態を変える行（URL を開く・close・`nav -click|-type`・`tab -send`・効果へのパイプ など）は対象ブラウザへ届き、そこで **保留** され、プロンプトの横に承認 picker が開く。そのブラウザで人が `approve` と、その要求に表示された確認用の符号を入力するまで何も実行されない。承認は既定では一件ずつだが、符号のあとで人が **そのプロンプト窓を閉じるまで** この CLI からの変更を確認なしで許可することもできる。この許可は同じ CLI を通るすべての経路（`bmxt mcp` · `bmxt exec` · `curl` · hub RPC）に効き、窓に赤い枠が出る。窓を閉じる · 再読み込みする · CLI が切断する · 鍵をロックする · 取り消す、のいずれかで終わる。閉じる · 削除する操作は常に一件ずつ承認する。エージェントからこの許可を求めてはならない。短い **`reason`** を付けること（要求と一緒に表示される）。拒否・時間切れは案内文を返す（exit 1）。回避して再試行しないこと。CLI 自身を変える行（`setting -set`・`sync -setname` など）は door から拒否される。人が REPL で実行する。他ブラウザのページ読み取り（`dom_list`・`tab_shot`）には、読まれる側のブラウザで `sync -allow <device> --dom|--capture` が必要。`--allow-mutations` は廃止（指定しても案内を出して無視）。拡張と CLI は同時に更新すること。古い常駐・peer は更新案内付きで拒否される。ページ由来の stdout は `<<<BMXT_UNTRUSTED_PAGE_DATA nonce=…>>> … <<<END_BMXT_UNTRUSTED_PAGE_DATA nonce=…>>>`（呼び出しごとに新しい乱数 nonce）で囲み、Web の内容と指示を区別できるようにする。

エージェントから **2 本目**の `bmxt` / `bmxt repl` を起動しないこと。`bmxt mcp` は `:17653` を bind **しない**。

MCP 設定例:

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

## この host の対象外

- **端末内**への `nav` / `dom` ページオーバーレイ描画（peer overlay の遠隔操作は todo §17 の範囲）
- `setting -list | picker` ピッカー / FSA / `chrome.storage` への直接アクセス（CLI bridge へは拡張機能が写しを送る）
- ネイティブメッセージング / CDP / Playwright
- 既定経路での公開 STUN/TURN
- 拡張のページ内 `RTCPeerConnection` の置き換え
- exec IPC の真のインクリメンタル配信（バッファ・ワンショットのみ）
