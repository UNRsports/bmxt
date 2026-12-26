# snapshot

<a id="snapshot"></a>

### `snapshot`

Save a scriptable **https** tab as a **Markdown snapshot** with **YAML frontmatter** (`title`, `url`, `savedAt`, `source: bmxt`) for **Obsidian** and similar tools, and open a saved snapshot by store + path. **`snapshot -save`** is **UI-handled**. **`snapshot -watch`** / **`-unwatch`** / **`-watch-list`** emit HostEffect **`snapshot_watch`**. **`snapshot --open-url`** / **`--open-file`** emit HostEffect **`snapshot_open`**.

A snapshot's factual absolute path is **`snapshot://store/path`**, not the origin `https` URL. The origin URL is a reference used by **`--open-url`**.

| Input | Effect |
|-------|--------|
| Bare **`snapshot`** + **Enter** | Prints usage and restores **`snapshot `** (continuation). Tab completes **`-save`**, **`-watch`**, **`-unwatch`**, **`-watch-list`**, **`--open-url`**, **`--open-file`**. |
| **`snapshot -save`** + **Enter** | Saves the **active tab of the last-focused normal browser window** (same target resolution as **`dom -list`**). |
| **`snapshot -save <tabId>`** + **Enter** | Saves the given tab id. |
| **`snapshot -watch [<tabId>]`** | Watches the tab's **exact absolute URL**. Measures page facts and chooses **`full-document`** or **`viewport-stitch`**. Keeps **one Markdown file** per URL. The tab title is prefixed with `[BMXt full]` or `[BMXt view]` while watching. |
| **`snapshot -unwatch [<tabId>]`** | Stops watching the tab's current URL and restores the title. The merged file and fragment cache are kept. |
| **`snapshot -unwatch --url <https-url>`** | Stops watching that absolute URL even if the tab is closed. |
| **`snapshot -watch-list`** | Lists watched URLs, capture mode, and file name. |
| **`snapshot --open-url --store <internal\|bridge> --path <path>`** | Opens the snapshot's origin page URL in a new tab. |
| **`snapshot --open-file --store <internal\|bridge> --path <path>`** | Asks the same-PC CLI to open the snapshot Markdown with the OS default app. The extension host cannot open the file by itself. If BMXt-CLI is not running or not connected, the prompt says so. If the connected CLI is too old for feature `snapshot_file_open`, the prompt asks for an update. Bridge files that already exist on disk, including another browser's `bridge/<browser>/…` path, are opened in place. Internal-only snapshots, and files the CLI does not already have, are copied to `~/.config/bmxt/open-cache/<browser>/snapshots/` and then opened. The CLI REPL opens an existing bridge file the same way; NonInteractive `bmxt exec` still prints the Markdown. |

You can also start a save from the **tabs picker** action menu (`:snapshot`).

**Watch (opt-in):** Default off. BMXt does not auto-scroll. Each scan keeps the text currently mounted in the target scroller or document, including off-screen text that is still in the DOM. **`full-document`** means that mounted text covers the page. **`viewport-stitch`** means full coverage is not proven (for example a virtualized list); BMXt still stores the mounted text, then adds newly mounted text after the user scrolls. Fragments go to `watch-cache/<urlhash>/` under the snapshot directory and stay out of **`search -list --snapshot`**. The merged file is rebuilt from containment, shared prefixes, and overlap so the same conversation is not appended again. Mounted text is joined in visual order, and a scan that jumps back to an earlier turn is split before merge. Fragments stay after **`-unwatch`**. Virtualized history that is not in the DOM is not recovered. The tabs picker shows the capture mode on watched rows. On a tab action menu, **Start snapshot watch** / **Stop snapshot watch** submits `snapshot -watch <tabId>` or `snapshot -unwatch <tabId>`. Mixed selections start watch; watch stops only when every selected URL is already watched. CLI / `bmxt exec` cannot run watch commands. On Firefox, watch does not start while https site access is missing, because the page cannot be read. A temporary add-on has no switch in about:addons. Grant access from the BMXt toolbar button or Alt+Shift+C, confirm with `aboutbmxt -system` that scripting + https host is ok, then try again.

**Storage destination** (configured in **`setting -list`**, not draft-only):

Every save writes **`bmxt_snapshots_v1`**. Disk destinations are mirrors. **`setting -reload`** overlays disk Markdown back onto the internal store (internal-only files are kept, and a newer internal `savedAt` is not replaced by an older disk copy). Local **`search -list --snapshot`** reads the internal store and, when the localhost CLI is connected, that browser's CLI bridge snapshots. **`search -list --peers`** asks the CLI with **`search_query`**; the CLI searches every browser's bridge snapshots.

CLI bridge writes, including watch scans that run in the background, use the Family connection owned by the open BMXt prompt window. The background asks that window to write. If the prompt window is closed, the internal save still succeeds and the disk mirror reports a write failure.

| Mode | Location |
|------|----------|
| **Bundled with settings** (default) | Follows settings storage: internal only, FSA **`bmxt-ui-settings/snapshots/`**, or CLI **`~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/`** |
| **Internal only** | **`bmxt_snapshots_v1`** with no disk mirror |
| **External folder** (independent) | Internal copy plus FSA **`bmxt-ui-settings/snapshots/`** (not available in Firefox) |
| **CLI bridge** (independent) | Internal copy plus the CLI bridge **`snapshots/`** directory |
| **Obsidian vault** | Internal copy plus user-picked vault folder → **`BMXt/snapshots/`** (FSA; independent of settings bundle path) |

**Notes:**

- **Uninstall:** Internal snapshots live in **`chrome.storage.local`** and are **removed when the extension is uninstalled**. Files mirrored to an **external settings bundle**, **CLI bridge directory**, or **Obsidian vault** remain on disk.
- **No in-app edit/delete yet.** To edit Markdown, use a filesystem destination and manage the files outside BMXt, then **`setting -reload`**.
- **`--peers` hits whose `--path` is `bridge/<other-browser>/…`:** `snapshot --open-file` on the extension asks the same-PC CLI, which can open every `bridge/<browser>/` directory. Search on the extension host still reads this browser's internal store and this browser's bridge copies.

Saved snapshots are searchable with **`search -list --snapshot`** (included in **`--all`**). In the search picker, **`→`** on a snapshot row opens the action list: origin page (`snapshot --open-url …`) or snapshot file (`snapshot --open-file …`).

**Implementation:** **`lib/features/snapshot/`** (`snapshot-save-tab.ts`, `snapshot-markdown.ts`, `snapshot-storage.ts`, `snapshot-vault-store.ts`, `snapshot-watch-*.ts`), effects **`search_snapshot`** and **`snapshot_watch`**, config keys **`bmxt_snapshot_storage_v1`**, **`bmxt_snapshot_watch_v1`**, and **`bmxt_snapshot_watch_fragments_v1`**. Fragment Markdown stays in **`bmxt_snapshot_watch_fragments_v1`** and, when a disk mirror exists, under **`watch-cache/`** in the snapshot directory. Neither is listed by **`search -list --snapshot`**.

