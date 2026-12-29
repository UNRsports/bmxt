# snapshot

<a id="snapshot"></a>

### `snapshot`

Save a scriptable **https** tab as a **Markdown snapshot** with **YAML frontmatter** (`title`, `url`, `savedAt`, `source: bmxt`, `snapshotSpec: 1`) for **Obsidian** and similar tools, and open a saved snapshot by store + path. **`snapshot -save`** and **`snapshot -rule-pick`** are **UI-handled**. **`-watch`**, **`-unwatch`**, **`-scan`**, **`-rule-set`**, **`-rule-delete`**, and **`-save --device`** emit HostEffect **`snapshot_ops`**. **`-watch-list`**, **`-rule-list`**, **`-read`**, **`-rule-candidates`**, and **`-rule-preview`** emit the read-only HostEffect **`snapshot_query`**. **`snapshot --open-url`** / **`--open-file`** emit HostEffect **`snapshot_open`**.

A snapshot's factual absolute path is **`snapshot://store/path`**, not the origin `https` URL. The origin URL is a reference used by **`--open-url`**.

The file format, file names, limits, and compatibility rules are defined in **[BMXT-SNAPSHOT/1](../spec/bmxt-snapshot.md)**.

| Input | Effect |
|-------|--------|
| Bare **`snapshot`** + **Enter** | Prints usage and restores **`snapshot `** (continuation). Tab completes **`-save`**, **`-watch`**, **`-unwatch`**, **`-watch-list`**, **`-scan`**, **`-read`**, **`-rule-pick`**, **`-rule-candidates`**, **`-rule-preview`**, **`-rule-set`**, **`-rule-list`**, **`-rule-delete`**, **`--open-url`**, **`--open-file`**. |
| **`snapshot -save`** + **Enter** | Saves the **active tab of the last-focused normal browser window** (same target resolution as **`dom -list`**). |
| **`snapshot -save <tabId>`** + **Enter** | Saves the given tab id. |
| **`snapshot -save [<tabId>] --rule <id>`** | Saves only the text selected by that capture rule. |
| **`snapshot -watch [<tabId>]`** | Watches the tab's **exact absolute URL**. Reads `document.body.innerText` in full, writes each capture under **`snapshots/cache/`**, and rebuilds **one Markdown file** per URL from those captures in the original text order. The tab title is prefixed with `[BMXt watch]` while watching. |
| **`snapshot -watch [<tabId>] --rule <id>`** | Watches the tab's URL and captures only the text selected by that capture rule. |
| **`snapshot -unwatch [<tabId>]`** | Stops watching the tab's current URL and restores the title. The merged file is kept, and watching the same URL again continues it. |
| **`snapshot -unwatch --url <https-url>`** | Stops watching that absolute URL even if the tab is closed. |
| **`snapshot -watch-list`** | Lists watched URLs and file names. An entry whose capture mode this version does not support is shown as paused. |
| **`snapshot -scan [<tabId>] --up\|--down [--max <n>]`** | On a tab that is already watched, capture, scroll 100 vh, wait 400 ms, and capture again until the edge, the position stops moving, or `--max` (1–10000) is reached. Default `-watch` still does not auto-scroll. The scan region is the watch rule's first `--include`, otherwise the primary scroller. Prints the step count and stop reason (`edge`, `stuck`, `max`). |
| **`snapshot -read --path <path>`** | Prints the Markdown of a snapshot in the internal store. Use the file name shown by `-watch-list` or a snapshot search hit. At most the first 2 MB is shown; open longer files with `--open-file`. |
| **`snapshot -rule-pick [<tabId>]`** | Opens the element picker on the tab. Saving from the picker runs `snapshot -rule-set …`. |
| **`snapshot -rule-candidates [<tabId>]`** | Lists the tab's URL, the URL each `--scope` would use, and up to 80 stable CSS selectors. Each row is `selector`, captured size, and a text sample, separated by tabs. |
| **`snapshot -rule-preview [<tabId>] --include '<selector>' [--exclude '<selector>']`** | Prints the text those selectors would capture on the tab now (at most the first 2 MB). Nothing is saved. |
| **`snapshot -rule-set [--id <id>] --scope <exact\|path\|host\|domain> --url <https-url> --include '<selector>' [--exclude '<selector>']`** | Creates a capture rule, or updates the rule given by `--id`. Repeat `--include` and `--exclude` for more selectors. |
| **`snapshot -rule-list`** | Lists rule ids, scopes, URLs, and included selectors. |
| **`snapshot -rule-delete --id <id>`** | Deletes a rule. |
| **`snapshot --open-url --store <internal\|bridge> --path <path>`** | Opens the snapshot's origin page URL in a new tab. |
| **`snapshot --open-file --store <internal\|bridge> --path <path>`** | Asks the same-PC CLI to open the snapshot Markdown with the OS default app. The extension host cannot open the file by itself. If BMXt-CLI is not running or not connected, the prompt says so. If the connected CLI is too old for features `snapshot_file_open` and `file_transfer`, the prompt asks for an update. Bridge files that already exist on disk, including another browser's `bridge/<browser>/…` path, are opened in place. Internal-only snapshots, and files the CLI does not already have, are copied to `~/.config/bmxt/open-cache/<browser>/snapshots/` and then opened. The CLI REPL opens an existing bridge file the same way; NonInteractive `bmxt exec` still prints the Markdown. |

You can also start a save from the **tabs picker** action menu (`:snapshot`), which submits one `snapshot -save <tabId>` per selected tab, joined with `;`.

**Large pages and transfers:** One snapshot holds up to about 50 MB of text. `-save` truncates longer text, and a watch stops appending when its merged file reaches that size. If the page does not answer within 30 seconds, `-save` fails instead of saving a partial copy.

- While a snapshot command you ran is capturing or transferring files, the prompt shows its progress (file name, bytes sent of the total, and the file number when there are several) and waits before taking the next command.
- **Ctrl+C** cancels. The file in transit is discarded; files already finished stay on the CLI bridge. The internal snapshot is kept either way. Closing the prompt window also discards the file in transit.
- Automatic `-watch` saves and saves started by the CLI or MCP transfer in the background without blocking the prompt.

**Watch (opt-in):** Default off. BMXt does not auto-scroll. If a paused watch from an older capture mode is still registered for the URL, `-watch` replaces it with a new watch and leaves the previous file in place. After watch starts, a settled scroll, or a debounced text change, BMXt reads the page's full `document.body.innerText`. Each capture is stored as Markdown under **`snapshots/cache/`**. The merged file is rebuilt from the saved body, the newest cached captures (up to 20 MB), and the current full text, so overlapping windows keep the original before/after order even when a long page virtualizes the middle and the latest tail stays visible. Lines that left later captures stay in the merged file. Unseen virtualized history is recovered only after it is scrolled into the page text, by hand or with `snapshot -scan`. **`search -list --snapshot`**, **`--all`**, and **`--peers`** skip **`snapshots/cache/`**. The merged `watch-v1-body-*.md` file stays searchable. The tabs picker marks watched rows. On a tab action menu, **Start snapshot watch** / **Stop snapshot watch** submits `snapshot -watch <tabId>` or `snapshot -unwatch <tabId>`. Mixed selections start watch; watch stops only when every selected URL is already watched. CLI, `bmxt exec`, and MCP run the same watch commands on a connected browser (see below).

**Watch and the BMXt window:** Watches run only while a BMXt prompt window is open. Closing the last prompt window pauses every watch: BMXt stops observing pages, removes the `[BMXt watch]` title mark, and saves nothing. Registrations are kept, also across browser restarts. When a prompt window opens again, watches resume automatically and capture what the page shows at that moment. Changes that appeared and disappeared while the window was closed are not recorded. Mirroring to the CLI bridge uses the prompt window's connection to the CLI.

**Capture rules (opt-in):** A rule narrows what is captured to chosen page elements. It is used only with `--rule <id>`. After `--rule`, the prompt offers the rules that cover the target tab, narrowest scope first.

- In the picker, hover to highlight an element, use the wheel or arrow keys to move to its parent or child, and click or press Enter to select it. **X** switches between including and excluding. Shift+wheel scrolls the page. The panel previews the text and offers the URL scope, `exact` by default. Ctrl+Enter saves and Esc cancels. Only the top document is selectable; content inside iframes and Shadow DOM is not.
- Quote selectors. `--scope` is `exact` (this URL), `path` (this path and below), `host` (this origin), or `domain` (this host and its subdomains).
- If the rule is unknown or does not cover the tab's URL, the command fails. If no included element is on the page, nothing is captured. A running watch skips that capture and shows `[BMXt watch: no match]` in the title and a note in `-watch-list`.
- Updating or deleting a rule stops the watches that use it. Their merged files are kept and are resumed only by the same rule with the same selectors.
- Rules live in **`bmxt_snapshot_rules_v1`** and are mirrored to **`snapshots/rules/<id>.json`** in the snapshot destination. **`setting -reload`** reads them back. Rule files are not searched.

**Running on another browser (`--device <id>`):** Every subcommand except `-rule-pick`, `--open-url`, and `--open-file` accepts `--device <id>` and then runs on that connected Family browser. The CLI, `bmxt exec`, and MCP `bmxt_run` use the same lines. On the CLI, `--device` may be omitted when exactly one browser is connected.

- Reads (`-watch-list`, `-rule-list`, `-read`, `-rule-candidates`, `-rule-preview`) are answered for any connected Family member, like search. `-read` and `-rule-preview` return at most the first 2 MB here too, with a notice when text was left out.
- Changes (`-save`, `-watch`, `-unwatch`, `-scan`, `-rule-set`, `-rule-delete`) are held on the receiving browser until the user approves that request. A [standing allow](sync.md#sync-prompt-session) for a CLI covers them except `-rule-delete`, which is always approved one at a time. A time-limited window for another browser covers all of them. The receiver checks the request again in the Rust core before running it.
- The receiving browser must support feature `snapshot_remote`. `-scan` also needs feature `snapshot_scan`.

```text
snapshot -watch <tabId> --device <id>
snapshot -scan <tabId> --up|--down [--max <n>] --device <id>
snapshot -watch-list --device <id>
snapshot -read --path <file> --device <id>
snapshot -rule-candidates <tabId> --device <id>
snapshot -rule-preview <tabId> --include '<selector>' --device <id>
snapshot -rule-set --scope path --url <https-url> --include '<selector>' --device <id>
snapshot -unwatch <tabId> --device <id>
snapshot -watch <tabId> --rule <ruleId> --device <id>
```

**Storage destination** (configured in **`setting -list`**, not draft-only):

Every save writes the internal snapshot store (IndexedDB **`bmxt_snapshots`**). Disk destinations are mirrors. **`setting -reload`** overlays disk Markdown back onto the internal store (internal-only files are kept). Local **`search -list --snapshot`** reads the internal store and, when the localhost CLI is connected, that browser's CLI bridge snapshots that are not stored internally. Each snapshot reports up to 100 matching lines, or its first 3 lines when the pattern is empty. **`search -list --peers`** asks the CLI with **`search_query`**; the CLI searches every browser's bridge snapshots.

| Mode | Location |
|------|----------|
| **Bundled with settings** (default) | Follows settings storage: internal only, FSA **`bmxt-ui-settings/snapshots/`**, or CLI **`~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/`** |
| **Internal only** | Internal store **`bmxt_snapshots`** with no disk mirror |
| **External folder** (independent) | Internal copy plus FSA **`bmxt-ui-settings/snapshots/`** (not available in Firefox) |
| **CLI bridge** (independent) | Internal copy plus the CLI bridge **`snapshots/`** directory |
| **Obsidian vault** | Internal copy plus user-picked vault folder → **`BMXt/snapshots/`** (FSA; independent of settings bundle path) |

**Notes:**

- **Upgrading from before 0.97.2:** Snapshots saved to an external folder or Obsidian Vault by older versions exist only on disk. Run **`setting -reload`** once to load them into the internal store.
- **Uninstall:** Internal snapshots live in the extension's **IndexedDB** and are **removed when the extension is uninstalled**. Files mirrored to an **external settings bundle**, **CLI bridge directory**, or **Obsidian vault** remain on disk.
- **No in-app edit/delete yet.** To edit Markdown, use a filesystem destination and manage the files outside BMXt, then **`setting -reload`**.
- **`--peers` hits whose `--path` is `bridge/<other-browser>/…`:** `snapshot --open-file` on the extension asks the same-PC CLI, which can open every `bridge/<browser>/` directory. Search on the extension host still reads this browser's internal store and this browser's bridge copies.

Saved snapshots are searchable with **`search -list --snapshot`** (included in **`--all`**). In the search picker, **`→`** on a snapshot row opens the action list: origin page (`snapshot --open-url …`) or snapshot file (`snapshot --open-file …`).

**Implementation:** **`lib/features/snapshot/`** (`snapshot-save-tab.ts`, `snapshot-db.ts`, `snapshot-markdown.ts`, `snapshot-storage.ts`, `snapshot-vault-store.ts`, `snapshot-watch-*.ts`, `snapshot-rule-*.ts`), effects **`search_snapshot`**, **`snapshot_ops`**, **`snapshot_query`**, and **`snapshot_open`**, file transfers in **`lib/features/file-transfer/`**, config keys **`bmxt_snapshot_storage_v1`** and **`bmxt_snapshot_rules_v1`**, and the IndexedDB **`bmxt_snapshots`** for files, watch registrations, and the watch cache. Cache Markdown lives under the logical path **`snapshots/cache/`** and is not listed by **`search -list --snapshot`**.

