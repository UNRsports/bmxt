# BMXt

> **English** documentation is first; **[日本語](README.ja.md)** is in a separate file.
>
> Full specs: **[`docs/`](docs/)**. Public welcome / privacy pages: **[`site/`](site/)** (GitHub Pages).

## Acknowledgements

BMXt exists thanks to the communities and tools that people all over the world have built.\
Heartfelt thanks for the many libraries it is allowed to use.

## Contents

- [📦️Installing BMXt](#installing-bmxt)
  - [🌐Browser extension](#browser-extension)
  - [🖥️BMXtCLI (local browser controller, WebRTC hub & management)](#bmxtcli-local-browser-controller-webrtc-hub--management)
- [Using BMXt](#using-bmxt)
  - [Extension](#extension)
  - [CLI](#cli)
    - [First-time setup (`bmxt setup`)](#first-time-setup-bmxt-setup)
- [Background](#background)
- [Development quick start](#development-quick-start)
- [Documentation](#documentation)
- [License](#license)

## 📦️Installing BMXt

This project consists of a browser extension and the terminal program BMXt CLI, but the extension alone is enough—including cross-browser linking.\
Consider adding the CLI when you want LLM-driven browser control via MCP, easier browser-to-browser connections, or the CLI bridge that keeps a copy of your settings and snapshots on disk.

### 🌐Browser extension

Install from your browser’s official store.

Chromium-based browsers via the Chrome Web Store, and Firefox via Mozilla Add-ons, are available.\
※Safari is not planned at this stage because of technical constraints.\
※BMXt is for desktop browsers; phone / mobile browser editions are not supported (support ended in 0.97.1).

- **[Chrome Web Store](https://chromewebstore.google.com/detail/bmxtdemobrowser-manipulat/ljadfdncbodcdkmhfneeopomipanafil)**
- **[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/bmxt/)**

### 🖥️BMXtCLI (local browser controller, WebRTC hub & management)

Prebuilt binaries ship on [GitHub Releases](https://github.com/UNRsports/bmxt/releases) under `cli-v*` tags—pick the asset for your OS.\
Builds are unsigned, so SmartScreen may warn.\
Allow them only when the file came from this repository’s Releases and the checksum matches.

- **Windows (x86_64)**
  1. Open the latest `cli-v*` release and download `bmxt-windows-x86_64.exe` (and `SHA256SUMS.txt` from the same release). → [GitHub Releases](https://github.com/UNRsports/bmxt/releases)
  2. Install the [Microsoft Visual C++ Redistributable (x64)](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist). Without it the binary exits immediately with no console output (exit code `-1073741515` / missing DLL).
  3. If Windows blocked the download, unblock the file in PowerShell, then confirm it starts:

     ```powershell
     Unblock-File .\bmxt-windows-x86_64.exe
     .\bmxt-windows-x86_64.exe --help
     ```

  4. Optional: verify the SHA-256 digest against `SHA256SUMS.txt`.

     ```powershell
     Get-FileHash .\bmxt-windows-x86_64.exe -Algorithm SHA256
     ```

  5. Running with no arguments starts the interactive REPL. Join the same Family as the extension (`sync -setup` / `sync -pair`) to control the browser from the terminal. For first-time use, `bmxt setup` does this for you — see [First-time setup](#first-time-setup-bmxt-setup).

- **macOS**
  - Not provided\
    ※The author does not own a Mac and cannot test on one, so no prebuilt binary is published.

- **Linux (x86_64)**
  1. From the latest `cli-v*` release, download `bmxt-linux-x86_64` and `SHA256SUMS.txt`. → [GitHub Releases](https://github.com/UNRsports/bmxt/releases)
  2. Make it executable, optionally place it on your PATH, then check help:

     ```bash
     chmod +x bmxt-linux-x86_64
     mv bmxt-linux-x86_64 ~/.local/bin/bmxt
     bmxt --help
     ```

  3. Optional: verify the checksum before first use.

     ```bash
     sha256sum -c SHA256SUMS.txt --ignore-missing
     ```

  4. Run `bmxt` (or `bmxt repl`) for the interactive peer. Join the same Family as the extension to link the browser. For first-time use, `bmxt setup` does this for you — see [First-time setup](#first-time-setup-bmxt-setup).


## Using BMXt

### Extension

Type into BMXt’s terminal surface.\
Press Tab in the terminal to open a command-candidate menu with help—use it as input assistance.

| Command | Description |
| ------- | ----------- |
| `setting -list \| picker` | Open BMXt and run this to open the settings GUI. Choose language to switch the UI language. |
| `setting -log-export` | Save this window's whole log, including activity received from other devices, as a text file. |
| `setting -set log-level <warn\|info\|debug\|trace>` | Choose how much `[sync]` activity from other devices the prompt log shows (default `info`). |
| `setting -storage bridge` | Keep a copy of your settings (and snapshots) in a folder managed by BMXt-CLI on the same PC. Works in Firefox too. |
| `tab -list` | List open tabs. |
| `tab -list \| picker` | Show open tabs in an intuitive list UI you can browse and operate. |
| `search -list --history` | Search browsing history as text. |
| `search -list --bookmark` | Find bookmarks by pattern from the same prompt. |
| `search -list --snapshot` | Search saved Markdown snapshots. The same URL can appear once for a page, history, bookmark, or snapshot; each row shows where that hit lives. |
| `snapshot --open-url --store <internal\|bridge> --path <path>` | Open a snapshot's origin page in a new tab. |
| `snapshot --open-file --store <internal\|bridge> --path <path>` | Ask the same-PC BMXt-CLI to open the snapshot Markdown. If the CLI is missing or too old, the prompt says so. |
| `snapshot -watch [<tabId>]` | Watch the tab's exact absolute URL, cache each full-page capture under `snapshots/cache/`, and keep one merged Markdown file. Cache files are not searched. The tab title shows a watch mark while watching. Watches run only while the BMXt window is open. |
| `snapshot -scan [<tabId>] --up\|--down [--max <n>]` | Scroll through a watched tab and capture it, for lazy-loaded or virtualized pages. |
| `snapshot -rule-pick [<tabId>]` | Pick page elements to create a capture rule. `snapshot -save --rule <id>` and `snapshot -watch --rule <id>` capture only those elements. |
| `snapshot -read --path <path>` | Print a saved snapshot (up to the first 2 MB). `snapshot -rule-candidates` and `snapshot -rule-preview` help write a capture rule. Add `--device <id>` to run snapshot commands on another connected browser. |

A hit's identity is its factual **absolute path**, then **channel** (`page` / `history` / `bookmark` / `snapshot`), then an **instance key** (tab id, visit time, bookmark id and name/date, snapshot store+path). A snapshot's absolute path is `snapshot://store/path`, not the origin `https` URL. In the search picker, **`→`** on a `[snapshot]` row chooses origin page or snapshot file. Opening the file needs BMXt-CLI on this PC, joined to the same Family. Details: [`docs/commands/search.md`](docs/commands/search.md), [`docs/commands/snapshot.md`](docs/commands/snapshot.md).

Settings and snapshots are always kept inside the extension; an external folder, an Obsidian Vault, or the CLI bridge holds a mirror. `setting -reload` reads that mirror back. If you saved snapshots to an external folder or Vault before 0.97.2, run `setting -reload` once. Details: [`docs/commands/setting.md`](docs/commands/setting.md).

One snapshot holds up to about 50 MB. While a snapshot or settings command you ran moves files to or from the CLI bridge, the prompt shows progress and waits. **Ctrl+C** cancels and discards the file in transit; finished files and the internal snapshot are kept.

### CLI

Use the same command grammar from a terminal.\
First join the same Family on the extension and CLI; preferably start one resident process, then operate.

Details (English): [`hosts/cli/README.md`](hosts/cli/README.md)\
Details (Japanese): [`docs/ja/commands/cli.md`](docs/ja/commands/cli.md)

#### First-time setup (`bmxt setup`)

> Requires CLI **0.4.0** or later and extension **0.96.6** or later. The current releases are CLI **0.4.7** and extension **0.97.2**. Password protection was added in CLI 0.4.6 / extension 0.97.1. Update both together to use the new snapshot and CLI bridge features.

`bmxt setup` is a hub-and-spoke terminal wizard that sets up the CLI and the browser extension in one pass. Pick an item on the hub, finish it, and return to the hub; when everything is ready, start the run. The first screen asks for the language (日本語 / English); the choice is saved as the CLI UI language and also reaches the browser through the settings push. You can change it later from the **Language** item on the hub.

You can also start the wizard from the interactive REPL: type `setup` (or `setup --answers <file>`) at the `bmxt` prompt. It reuses the REPL's connection (the daemon it is attached to, or the REPL's own listener) and returns to the prompt when it finishes.

1. **Family** — created here if the CLI has not joined one yet.
2. **Connection host** — uses the running daemon if there is one; otherwise the wizard itself listens on `127.0.0.1:17653`.
3. **Browser extension** — the wizard shows `http://127.0.0.1:17653/setup#c=…` (valid for 5 minutes, single use). Open it in a browser that has BMXt installed (`o` opens your default browser). When the page and the terminal show the same 6-digit code, press `y` in the terminal to approve. The extension joins the Family; press the button on the page to open the prompt window, which connects over WebRTC.
4. **Settings push** — optionally overwrites **all** UI settings in that browser with the CLI's settings (once, within a 10-minute window). The previous settings are backed up in the extension; run `setting -restore-setup` in BMXt to restore them. Extensions too old to accept the push get a warning and the push is skipped.
5. **Optional items** — start the daemon at login (leave unchanged / register / remove), add BMXt to Cursor's MCP settings (existing file is backed up), save your choices as an answer file.

**Add a browser** joins another browser to the Family at any time (for example a second browser profile, or a browser on top of an existing setup). Each browser goes through the same page and 6-digit code; right after approval you choose whether to send the CLI settings to that browser. When the CLI is already in a Family, the hub starts on this item. Press `a` to add one more, and `a` on the final screen also adds another browser after a run. While the first browser is still waiting for its settings push, run Begin first (only one setup page is accepted at a time).

If the setup page cannot be used (old extension, missing permission), press `f` on the browser-extension screen to join with an invite code instead: run `sync -pair <code>` in the BMXt prompt, or press `w` to write an owner-only invite file. This path does not push settings.

`bmxt setup --answers <file>` pre-applies choices from an answer file and skips the language screen (the file's `locale`, if set, is applied). Approving the 6-digit code cannot be skipped.

**Breaking:** Family envelopes are v2 only; update the CLI and the extension together.

#### Password (required)

BMXt keeps the Family key encrypted under a password that only you know, and asks for it before anything can join, sync, or approve changes. Use the same password on every browser and the CLI. In the extension, manage it with the `password` command (`password -set`, `-unlock`, `-session 5`, …): the password is typed only in the dedicated password field that replaces the prompt line for that question, or when the CLI asks on the terminal — never give it to an agent. The key is Locked again when the browser restarts (while it is Open, Family sync runs), and the daemon started at login stays locked until you run `bmxt daemon -start` in a terminal. Approving held changes needs a short approval session (5 or 15 minutes) opened with the password; closing the BMXt window ends it. While approval is active the prompt sign is `!!!>` instead of `>`. Every request from another device passes the browser's gatekeeper, **BMXt-gate**, which decides, enforces, and records it; `sync -audit` shows the audit log.

Changes from the CLI or an MCP agent are approved one at a time by default. When approving one, you can instead allow that CLI's changes without asking **until the prompt window closes** (or the CLI disconnects, the key is locked, or you revoke it). This covers everything sent through that CLI. While it is on, the window has a red frame and the device's name starts with `*`. Closing and deleting are still approved one at a time. Requests and decisions are recorded in the prompt log as `[sync]` lines (`setting -set log-level` sets how many are shown). Details: [sync → standing allow](docs/commands/sync.md#sync-prompt-session).

**Updating from a version before extension 0.97.1 / CLI 0.4.6:** the old plain-text Family is discarded (after you confirm) and every device re-joins with a new `bmxt-inv2.` invite or `bmxt setup`. Back up UI settings first with `setting -export` if you like. A forgotten password cannot be recovered. See [sync → Password protection](docs/commands/sync.md#sync-password).

#### Commands

| Command | Description |
| ------- | ----------- |
| `bmxt setup` | First-time wizard: language, Family, extension link, settings push, autostart, Cursor MCP (see above). Also `setup` inside the REPL (`setup help` for the manual; Tab completes `setup` / `--answers`). |
| `sync -setup` / `sync -pair` | Join the same Family as the extension. |
| `bmxt daemon -start` | Preferred resident after Family join (door + WebRTC). Check with `bmxt system -list`; stop with `bmxt daemon -close`. |
| `bmxt` / `bmxt repl` | Interactive peer. While the daemon is running, attaches as a controller and drives the browser from the terminal. |
| `tab -list --peers` | List tabs on connected peers (in the REPL; `| picker` opens a picker). |
| `snapshot --open-file --store bridge --path <path>` | Open a CLI-managed snapshot Markdown with the OS default app (`xdg-open` on Linux). The extension's `--open-file` is carried out by this same-PC CLI. |
| `snapshot -watch <tabId> --device <id>` | Run snapshot commands (`-save`, `-watch`, `-unwatch`, `-watch-list`, `-scan`, `-read`, `-rule-*` except `-rule-pick`) on a connected browser. Changes wait for approval on that browser. `-read` and `-rule-preview` show up to the first 2 MB. |
| `nav -scroll --tab <tabId> --up\|--down --device <id>` | Scroll a page region in a connected browser without clicking. |
| `bmxt exec -- 'tab -list --peers'` | Non-interactive oneshot (scripts / LLMs). `POST /v1/exec` to the resident door. |
| `bmxt mcp` | stdio MCP facade. Connect from Cursor and similar tools to the same resident. |



## Background

Tired of “picking which browser to use”?\
Whichever you choose, the tab layout and chrome shift a little—and you still end up bouncing between the mouse and shortcuts.


>I just want to browse the web; I don’t want to register an account or send my information elsewhere.\
>How do you reach what you need by the shortest path—from open tabs and from history?\
>When you use several browsers for different purposes, how do you see the whole picture?\
>When you want to organize tabs and bookmarks efficiently with natural language, on your own PC only?\


We’re supposed to be using “software,” yet the way we use it is fixed—and it isn’t soft at all.\
It can do so much more; let’s love our tools a little more 🕺💕

Everything is documented here, and there are a few modest movies on YouTube.\
The author wants to keep building BMXt as a tool that stays close to people—helping each user realize an “ease of use of information” that fits them.

## Development quick start

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Load unpacked from **`.output/chrome-mv3-dev`** in `chrome://extensions` (Developer mode). Full steps: **[Development](docs/development.md)**.

`pnpm run verify` is the CI gate. It includes `pnpm run check:command-surface` (every manifest command, subcommand, and effect is named by a test), `pnpm test`, and `cargo test` for each crate with tests, including `bmxt-core`’s `command_surface` test and the CLI, security, vault, gate, and sync crates. `pnpm run coverage` and `pnpm run coverage -- e2e`, and the long `pnpm run fuzz -- all --time 300`, are local only and are not part of `verify`. CLI unit tests use an ephemeral fake door and do not bind `127.0.0.1:17653`.

## Documentation

| Doc | Topic |
|-----|--------|
| [Overview & key specs](docs/overview.md) | Technical overview, permissions, reproducible builds, pnpm |
| [Commands](docs/commands.md) | Token model, command list, and per-command specs under [`docs/commands/`](docs/commands/) |
| [Architecture](docs/architecture.md) | Prompt semantics, closed IR, bmxtRule / bmxtCandidate, jobs, adding commands |
| [Key bindings](docs/keybindings.md) | Prompt key bindings |
| [BMXT-WIRE/2](docs/spec/bmxt-wire.md) | Normative spec for Family peer traffic (Chrome / Firefox / CLI) |
| [BMXT-SNAPSHOT/1](docs/spec/bmxt-snapshot.md) | Normative spec for snapshot files and watch |
| [Development](docs/development.md) | Dev startup, testing, layout, sources, release notes procedure |
| [Changelog](docs/changelog.md) | Extension and CLI version history (paired releases) |
| [changeReport](docs/change-report.md) | Implementation overview (versions / eras / themes) with plain technical notes |
| [README.llm.md](README.llm.md) | Consolidated single-file docs for LLMs / coding agents (README + specs + MCP + changeReport) |
| [Build & store](docs/build-and-store.md) | Production build, store submission, license |
| [`site/`](site/) | GitHub Pages: privacy (`index.html`), welcome (`welcome.html`) |

Package-local notes: [`tests/README.md`](tests/README.md), [`hosts/README.md`](hosts/README.md), [`hosts/cli/README.md`](hosts/cli/README.md).

Japanese docs: **[`docs/ja/`](docs/ja/)** · Root Japanese README: **[README.ja.md](README.ja.md)**.

## License

This project is licensed under [Apache License 2.0](./LICENSE).
