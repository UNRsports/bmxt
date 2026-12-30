# Commands

> See also the files under [`commands/`](commands/).

<a id="command-line-token-model"></a>

## Command-line token model (first / second commands)


BMXt’s shell is **command-line driven**. Specs and implementations should use a consistent token model:

1. **First command, then second command** — Name the **first command** (e.g. `tab`, `session`) and, when applicable, the **second command** next (e.g. `-list`, `-new`). Documentation and parsing follow that order.
2. **No abbreviated spellings for first/second commands** — Do not register alternate short forms for either tier (e.g. do **not** map `-l` to `-list`). **Tab completion** should offer **canonical full tokens** only for this pattern. Older top-level aliases in the README (e.g. `help`/`?`) may remain for backward compatibility; **do not** add new short aliases when introducing **new** first/second families.
3. **Enter when a second command is required** — If the first command is **not actionable** without a configured second command, pressing **Enter** with only the first token must show **usage or a placeholder** for the missing second token, then **restore the prompt** to `firstCommand ` (first command plus one trailing ASCII space) with the **cursor at the end**, ready to type the rest. **Rust** returns `msgs` + `promptPrefix` (e.g. via `require_second_token` / `msgs_with_prompt`); the TS host only expands i18n and calls `setContinuationPrompt`. Do **not** invent Enter continuation in TypeScript (see **[Prompt semantics (Rust SoT)](architecture.md#prompt-semantics-sot)** and **[Command add procedure](architecture.md#command-add-procedure)**).

<a id="command-list"></a>


### Per-command specs

| File | Topic |
|------|--------|
| [lifecycle.md](commands/lifecycle.md) | Process lifecycle & terminal session state |
| [aboutbmxt.md](commands/aboutbmxt.md) | `aboutbmxt` |
| [dom.md](commands/dom.md) | `dom` |
| [search.md](commands/search.md) | `search` |
| [bookmark.md](commands/bookmark.md) | `bookmark` |
| [history.md](commands/history.md) | `history` |
| [snapshot.md](commands/snapshot.md) | `snapshot` |
| [nav.md](commands/nav.md) | Nav mode |
| [translate.md](commands/translate.md) | `translate` |
| [setting.md](commands/setting.md) | `setting` |
| [session.md](commands/session.md) | `session` |
| [sync.md](commands/sync.md) | `sync` |
| [cli.md](commands/cli.md) | Terminal CLI peer |
| [picker-and-tabs.md](commands/picker-and-tabs.md) | Picker UI, `tab`, URL lines |

## Command List


`help` or `?` shows the same command overview as in-app help.

| Command | Description |
|----------|------|
| `help` / `?` | Show help |
| `aboutbmxt` | Open the welcome page, or **`aboutbmxt -system`** for API capability check (see **[`aboutbmxt`](commands/aboutbmxt.md#aboutbmxt)**) |
| `tutorial` | Interactive coach for `tab -list \| picker` (`tutorial` / `tutorial -start` / `tutorial -skip`; auto-starts on first launch) (**since 0.8.7**) |
| `setup` / `setup --answers <file>` / `setup help` | Setup wizard (extension 0.96.6+ / CLI 0.4.0+). Runs in a terminal: `bmxt setup`, or `setup` typed in the `bmxt` REPL. In the extension prompt it only prints guidance; `setup help` shows the manual. See **[CLI](commands/cli.md)** |
| `clear` | Clear the on-screen log (`setting -log-export` still includes cleared lines) |
| `exit` | Close the **active terminal session**; when it is the **last** session, close the BMXt window and **end the BMXt process** (all persisted process state is cleared — see [BMXt process lifecycle](commands/lifecycle.md#bmxt-process-lifecycle)) |
| `tab` | Show available options, then restore prompt to `tab ` for option input |
| `tab -list [-url] [--device <id>\|--peers]` | List open tabs as a plain tree (IDs included); `-url` adds URLs; `--peers` merges connected Family peers |
| `tab -list [-url] \| picker` | Open tab picker column; supports search, multi-select marker `#`, and bulk modes |
| `tab -list \| tab -send <deviceId> [--close]` | Copy listed tabs (group titles preserved) to a connected peer; `--close` closes only successfully opened **local** source tabs |
| `tab -send <deviceId> <url…> [--group <title>] [--close]` | Send URLs to a connected Family peer (command bus); `--close` closes successful local sources |
| `tab -exit -list` | Close tab picker column in this session (including `group new` picker) |
| `tab -setting -page-active --auto \| --manual` | Tab picker: toggle whether moving the highlight auto-activates the tab (`--auto` default; `--manual` uses Alt+↑↓); saved in `chrome.storage.local` |
| `tab -pin-on` / `tab -pin-off [<tabId>…] [--device <id>]` | Pin / unpin tabs (no id = operation-target tab); also a pipe consumer (`tab -list \| tab -pin-on`). Tab picker action menu offers the same (**since 0.97.1**) |
| `tab -pull --device <id> --tab <tabId…> [--window <id>] [--before <tabId>] [--group <groupId>\|--ungroup] [--close]` | Open a Family peer's tabs on this browser at the given spot (http(s) only, background tabs). The peer tabs stay open unless `--close` is typed; then only the tabs that opened here are closed, as a separate request held for approval on the peer (BMXT-WIRE §9.1). Tab picker `move` from a peer onto a local row builds this line. Browser window only (the CLI refuses it) |
| `tab -activate <tabId> [--device <id>] [--focus]` | Activate a tab; `--focus` brings its window forward |
| `tab -new [--window <id>] [--device <id>]` | Open a blank tab |
| `tab -shot --device <id> --tab <n> [--quality <0-100>]` | DOM schematic JPEG and path inventory of a peer tab (for MCP / LLM visual ops) |
| `tab -moveurl <url>` | Focus matching URL tab or open new tab (http/https) |
| `tab -nowurl` | Print current tab URL |
| `tab help` | Show the `tab` manual section |
| `dom` | Print usage and restore the prompt to `dom ` (trailing space) so you can enter `-list` |
| `dom -list [--normal\|--with] [--html\|--react] [--tag] [--paths] [<pattern>]` | List DOM nodes from the active tab as plain lines (default **`--normal --html`**); optional case-insensitive substring filter; scriptable **https** only. **`--paths`** appends the DOM path on each row. **Inventory** for later **`nav -click\|-move\|-type --path`** |
| `dom -list … \| picker` | Open a read-only DOM picker column (same picker chrome as `search -list … \| picker`); mode **`--normal`** or **`--with`**; flavor **`--html`** or **`--react`** |
| `dom -exit -list` | Close DOM list picker column in this session |
| `search` | Print usage and restore the prompt to `search ` for `-list` |
| `search -list [--all\|--history\|--bookmark\|--page\|--snapshot] [--device <id>\|--peers] [<pattern>]` | Plain search hit list (default scopes = **`--all`** when no scope token). `--peers` merges connected Family peers. Case-insensitive substring (no regex in v1). Each hit is a separate row per absolute path + channel + instance key, and shows where it lives. Each snapshot reports up to 100 matching lines |
| `search -list … \| picker` | Open a search picker column with in-picker progress, detail view (**→**), **`[history]` / `[bookmark]`** open-target tree, and **`[snapshot]`** → origin page / snapshot file. **`--all`** (default when you run **`search -list `** with no scope token) searches history, bookmarks, open **https** tab text, and saved snapshots in parallel |
| `search -exit -list` | Close search list picker column in this session (cancels an in-flight **`search-list`** job via the session job runner) |
| `bookmark -list [--folder <id>] [--device <id>\|--peers]` | Local: folder-tree list (`open_plain_list`); `| picker` opens bookmark picker. Peers: `search -list --bookmark` path |
| `bookmark -add` / `-folder` / `-remove` / `-move` | Create URL or folder; remove/move by bookmark id (pipe: `… \| bookmark -remove` / `… \| bookmark -move --parent <id>`) |
| `bookmark -send <deviceId> [--open\|--save\|--both]` | Family send: open tabs (`open_tabs`), save as bookmarks (`bookmarks_import`), or both (default **`--open`**) |
| `bookmark -backup` / `-restore` | ZIP backup / restore of the bookmark tree (versioned JSON under `bmxt-browser-backup/`) |
| `history -list [<pattern>] [--device <id>\|--peers]` | Local: date-tree list (`open_plain_list`); `| picker` opens history picker. Peers: `search -list --history` path |
| `history -delete` / `-delete-range` | Delete history by URL(s) or time range (`--from` / `--to` ISO or epoch ms); pipe: `… \| history -delete` |
| `history -backup` / `-restore [--as-bookmarks]` | ZIP export; restore cannot rewrite Chrome history DB — loads list or creates bookmarks |
| `nav` | Print usage and restore the prompt to `nav ` (trailing space) for `-enter`, `-exit`, `-windowclose`, or path ops |
| `nav -enter` | Arm **Interactive** nav mode / HUD (see **[Nav mode](commands/nav.md#nav-mode)**); does not show the page overlay until you press **Alt** |
| `nav -enter --device <id> --tab <tabId>` | **Remote nav** on a Family peer's tab over [BMXT-WIRE/2](spec/bmxt-wire.md); typing stays in this prompt and only committed text is sent (**since 0.97.1**; see **[Nav mode](commands/nav.md#nav-mode)**) |
| `nav -click\|-move\|-type --tab <id> --path <dotted> [--device <id>]` | **Discrete** path ops (no HUD). `-type` needs `--text`. MCP / NonInteractive use these — not `nav -enter` |
| `nav -scroll --tab <id> --up\|--down [--selector <selector>] [--step <vh>] [--device <id>]` | Move a page scroll region without clicking. No approval hold. See **[Nav mode](commands/nav.md#nav-mode)** |
| `nav -exit` | Disarm nav mode (turn Alt overlay **off** first) |
| `back` | History back on the **target** active tab (immediate). Batch: `tab -list \| back` |
| `forward` | History forward on the target active tab (immediate). Batch: `tab -list \| forward` |
| `reload` | Reload the target active tab (immediate). Batch: `tab -list \| reload` |
| `close` | Close the target tab after **y/n** confirm; `close <tabId>` closes that id without confirm. Batch: `tab -list \| close` |
| `nav -windowclose` | Close the **window that contains the target tab** after **y/n** confirm (never the BMXt window) |
| `translate` | Print usage and restore the prompt to `translate ` for `-on`, `-off`, or `-setting` |
| `translate -on` | Enable translation assist (nav typing preview under the prompt; see **[`translate`](commands/translate.md#translate)**) |
| `translate -off` | Disable translation assist |
| `translate -setting` | Restore `translate -setting ` and show `--ja-en` / `--en-ja` choices (Tab menu) |
| `translate -setting --ja-en` | Save **ja → en** pair (default); round-trip preview and nav commit use English on Alt hold |
| `translate -setting --en-ja` | Save **en → ja** pair; round-trip preview and nav commit use Japanese on Alt hold |
| `setting` | Print usage and restore the prompt to `setting ` for `-list` |
| `setting -list` | Plain list of current UI settings (locale, appearance, storage mode summary) |
| `setting -list \| picker` | Open the **settings picker** column (UI locale, appearance, **storage** internal/external/CLI bridge, **snapshot storage** bundled/internal/external/Obsidian Vault/CLI bridge, **Family sync** display name + setup guide, export/import zip); **each apply submits a one-shot `setting …` line and saves immediately** |
| `setting -set <key> <value>` | Save one setting immediately (closed key set: locale / toggles / appearance scalars / highlight colors / sync timing / `log-level`; image **clear** via `-set`, image **import** via `setting -bg-import`) |
| `setting -log-export` | Download this window's whole log (including cleared lines and activity from other devices) as a text file. Browser window only (the CLI refuses it) |
| `setting -export` / `-import` / `-bg-import` / `-reset-default` / `-restore-setup` / `-storage` / `-pick-dir` / `-reload` / `-snapshot-storage` / `-snapshot-pick-dir` / `-sync-guide` | One-shot setting ops (same path as picker applies; see **[`setting`](commands/setting.md#setting)**) |
| `setting -exit -list` | Close the settings picker column in this session |
| `snapshot -save [<tabId>] [--rule <id>]` | Save the active tab (or given tab) as a Markdown snapshot with YAML frontmatter (Obsidian-compatible); storage destination follows **setting** snapshot storage; `--rule` saves only the text selected by that capture rule Up to about 50 MB per snapshot |
| `snapshot -watch [<tabId>] [--rule <id>]` | Watch the tab's exact absolute URL, cache each full-page capture under `snapshots/cache/`, and keep one merged Markdown file; `--rule` limits capture to that rule. Watches run only while a BMXt prompt window is open |
| `snapshot -unwatch [<tabId>]` / `snapshot -unwatch --url <https-url>` | Stop watching; the merged file is kept |
| `snapshot -watch-list` | List watched URLs and file name |
| `snapshot -scan [<tabId>] --up\|--down [--max <n>]` | Scan a watched tab: scroll, wait, and capture until the edge or `--max` |
| `snapshot -read --path <path>` | Print the Markdown of a saved snapshot (up to the first 2 MB) |
| `snapshot -rule-pick` / `-rule-candidates` / `-rule-preview` / `-rule-set` / `-rule-list` / `-rule-delete` | Create and manage capture rules (see **[`snapshot`](commands/snapshot.md)**) |
| `snapshot … --device <id>` | Run a snapshot command on another connected browser (except `-rule-pick`, `--open-url`, and `--open-file`) |
| `snapshot --open-url --store <internal\|bridge> --path <path>` | Open the snapshot's origin page URL |
| `snapshot --open-file --store <internal\|bridge> --path <path>` | Open the snapshot Markdown file via the same-PC CLI (prompt explains if the CLI is missing) |
| `session` | Print usage and restore the prompt to `session ` for second tokens (see **[`session`](commands/session.md#session)**) |
| `session -new [name]` | Create a new **terminal session** and switch to it; optional display name |
| `session -list` | Plain list of terminal sessions (index, display name, active marker) |
| `session -list | picker` | Inline session picker on the prompt (↑↓ · **Enter** / **1–9** switches immediately by index) |
| `session -switch [name]` | Inline session picker by **display name** (type to filter · **Enter** inserts `session -switch <name>` · **Enter** again runs switch); direct `session -switch <name>` also works |
| `session -next` / `session -prev` | Cycle the active terminal session |
| `session -setting-name [name]` | Rename the current session (bare: prompt pre-filled with current display name) |
| `session <n>` | Switch to terminal session number **n** (1-based) |
| `sync` | Print usage and restore the prompt to `sync ` (Family local sync — see **[`sync`](commands/sync.md#sync)**; **since 0.9.0**) |
| `sync -setup` | Guided **prompt dialogue**: Family → role → copy / save / paste / open handshake codes; asks for the password first when needed (recommended for first join) |
| `sync -connect <deviceId>` | Reconnect to a roster member (auto offer/answer role; same dialogue) |
| `sync -status` | Device id, Family, members, WebRTC connection state |
| `sync -pair` / `sync -pair <invite>` | Show Family invite (QR payload) or join from invite |
| `sync -members` | List Family roster + discovered devices |
| `sync -offer` / `sync -answer <code>` / `sync -accept <code>` | Advanced CLI handshake (`bmxt-rtc1.`); prefer the `sync -setup` / `-connect` dialogue |
| `sync -ping <deviceId>` | Ping a connected peer over the DataChannel |
| `sync -remote-nav [--on\|--off]` | Allow / refuse remote nav from Family peers (default **on**; no flag prints the current state) (**since 0.97.1**) |
| `sync -allow <deviceId> --dom\|--capture\|--all` | Let that device run `dom -list` and/or `tab -shot` on this browser |
| `sync -deny <deviceId> [--dom\|--capture\|--all]` | Revoke those read grants (default `--all`) |
| `sync -setname <name>` | Set the Family display name |
| `sync -audit` | BMXt-gate audit log: newest 50 inbound verdicts, approvals and refusals (tokens only; see **[audit log](commands/sync.md#sync-audit)**) |
| `password -status` / `-set` / `-unlock` / `-lock` / `-change` / `-session 5\|15` / `-join` / `-purge-legacy` / `-reset` | Password vault (todo §37). Never takes the password as an argument: a dedicated password field appears instead (see **[`password`](commands/sync.md#password)**) |
| `close` / `c <tabId>` | Close tab by id (no confirm) |
| `close` / `c` (pipe) | With pipe input from `tab -list`, close every listed tab (see **Pipes** below) |
| `back` / `forward` / `reload` (pipe) | Same producer → batch history / reload on listed tabs |
| `group new` / `group new <tabId> …` | Create tab group — interactive tab picker when no tab ids, or non-interactive with explicit ids |
| `move --window <id> […]` | Move tabs (pipe or explicit ids). Optional `--before-tab`, `--group` (join dest group), `--ungroup`, or **`--as-group <gid>…`** (move each Chrome tab group as a unit via `chrome.tabGroups.move`; not with `--group` / `--ungroup`) |
| `new-window […]` | Move tabs into a new window (pipe or explicit ids). Optional **`--as-group <gid>…`** preserves those groups (sequential `tabGroups.move`) |

**Compound commands (`&&` / `||` / `;`):** Join multiple commands on one line with **`&&`**, **`||`**, or **`;`** (quoted regions and `\&&` / `\||` / `\;` escapes are respected). Segments run **left to right** with shell-style short-circuit: **`&&`** runs the next segment only after exit status **0**, **`||`** only after a non-zero status, **`;`** always. Each segment returns a numeric **exit status** (0 = success; usage/parse = 2; unknown command = 127; other failures = 1). Continuation-only inputs (e.g. bare `dom`) and interactive pickers (`<list> | picker` after any `-list`, bare `session -switch`, bare `session -setting-name`) cannot be used inside a compound line.

**Pipes (`|`):** Within each list-operator segment (or on a standalone line), chain a **producer** and a consumer with **`|`**. Producers: plain **`tab -list`** (and other `-list` commands), or **`#t:<id>…` tab chips** built with **`tab:`** / **`tab::{needle}`** (see below). Example: **`tab -list | close`** or **`#t:12 #t:34 | back`**. Between stages BMXt passes a **`bmxtRule`** stream (**`bmxt-rule/1`**). Consumers (see **`pipe/consumers/registry.ts`**): **`picker`** (picker from producer **`ListResult`**), **`open`** / **`open --window`** / **`open --into-window`** / **`open --into-group`** (URLs), **`jump`** (`page.open` / `search.hit` / `dom.node`), **`move`** / **`new-window`** (tabs), **`back`**, **`forward`**, **`reload`**, **`close`** / **`c`** (accept **`page.open`**), **`tab -send <deviceId>`** (Family open), **`bookmark -remove`** / **`bookmark -move`** / **`bookmark -send`**, and **`history -delete`**. Kind mismatches and unsupported consumers fail with exit status **1** on **stderr**. Picker Enter for search / DOM / session / setting save·cancel / tab move·group·new-window builds the same typed lines and re-enters via **`submitLine`** (CUI parity).

**Tab chips (`tab:`):** Type **`tab:`** to open open-tab candidates (favicon + title). Pick inserts a **`#t:<id>`** chip and **closes** the menu. **Enter** with exactly one chip activates that tab and focuses its window; two or more chips without a pipe is an error (use **`|`** for batch ops). Type a **Space** before Enter to reopen candidates and pick more tabs for a pipe. After **`|`**, press **Tab** for pipe consumers (**`picker`** / **`open`** / **`jump`** / **`back`** / **`forward`** / **`reload`** / **`close`** / **`c`** / **`tab`**). **`tab:{needle}`** (or plain text after Space) filters by title; **`tab::{needle}`** filters by URL. Then pipe: **`#t:… | back`** / **`reload`** / etc. A trailing incomplete **`tab:`** is stripped when the pipe runs.

**Redirects (`>` / `>>` / `2>` / `2>>`):** Within a segment, redirect **stdout** (`>` / `>>`) or **stderr** (`2>` / `2>>`) to a **null sink** only: **`null`** or **`/dev/null`** (quoted regions and `\>` escapes are respected). The redirected channel is discarded from the terminal log. Other targets are rejected (exit status **2**). OS file paths are out of scope.

**BMXt POSIX Profile:** BMXt is **not** a full IEEE Std 1003.1 shell. The interactive terminal follows a documented profile: argv-style segments, numeric exit status (**0 / 1 / 2 / 127** · `EXIT_*` constants only), stdout/stderr channels (stderr lines render in a distinct color), `|` with a **closed** producer/consumer registry + **`bmxtRule`**, list operators **`&&` / `||` / `;`**, null-sink redirects, and a single **`CommandEntry`** registry for compound/pipe segment dispatch (`lib/features/command-line/commands/`). Background commands fall through to Service Worker **`RUN_CMD`** (effects remain Chrome adapters; `SessionPatch.appendLog` may carry `channel`). **The Terminal CLI peer (`bmxt` / `bmxt exec`) uses the same I/O meaning** (completion buffer of UTF-8 lines → OS FDs or IPC); see todo §13–§15 and [`_context/cli-peer/CONTRACT.md`](../_context/cli-peer/CONTRACT.md). Delivery is a **completion buffer** today (not true incremental streaming).

**Profile discipline (todo §15 — required when adding commands):** (1) exit via `EXIT_*` only · (2) success → stdout, diagnostics → stderr · (3) picker / TUI / handshake ask only under **Interactive** · (4) CLI command output via **`CommandIo`** (`pnpm run check:cli-command-io`) · (5) pipes = closed consumers / `bmxtRule` only. Checklist: [`shared/manifest/templates/new-command.checklist.md`](../shared/manifest/templates/new-command.checklist.md) · skill `bmxt-add-command`.

Out of scope: job control, subshells, command substitution, OS file path redirects, and external process launch.

**Note — `clear` vs `exit` vs closing the window:** `clear` only clears the **on-screen log of the active terminal session**; the BMXt window and other in-memory session/picker state stay as they are. **Closing the BMXt window** (× button) or **`exit`** on the **last** session closes the window and **discards** all UI-held session logs and picker state (legacy **`chrome.storage.local`** process keys are cleaned up by the Service Worker). **Command history is kept** unless you use the **`reset-bmxt`** shortcut. **`exit`** with **multiple sessions** removes only the active session and switches to another. See **[BMXt process lifecycle](commands/lifecycle.md#bmxt-process-lifecycle)** and **[Terminal session state](commands/lifecycle.md#terminal-session-state)**.

