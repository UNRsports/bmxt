# snapshot

<a id="snapshot"></a>

### `snapshot`

Save a scriptable **https** tab as a **Markdown snapshot** with **YAML frontmatter** (`title`, `url`, `savedAt`, `source: bmxt`, `snapshotSpec: 1`) for **Obsidian** and similar tools, and open a saved snapshot by store + path. **`snapshot -save`** is **UI-handled**. **`snapshot -watch`** / **`-unwatch`** / **`-watch-list`** emit HostEffect **`snapshot_watch`**. **`snapshot --open-url`** / **`--open-file`** emit HostEffect **`snapshot_open`**.

A snapshot's factual absolute path is **`snapshot://store/path`**, not the origin `https` URL. The origin URL is a reference used by **`--open-url`**.

The file format, file names, limits, and compatibility rules are defined in **[BMXT-SNAPSHOT/1](../spec/bmxt-snapshot.md)**.

| Input | Effect |
|-------|--------|
| Bare **`snapshot`** + **Enter** | Prints usage and restores **`snapshot `** (continuation). Tab completes **`-save`**, **`-watch`**, **`-unwatch`**, **`-watch-list`**, **`--open-url`**, **`--open-file`**. |
| **`snapshot -save`** + **Enter** | Saves the **active tab of the last-focused normal browser window** (same target resolution as **`dom -list`**). |
| **`snapshot -save <tabId>`** + **Enter** | Saves the given tab id. |
| **`snapshot -watch [<tabId>]`** | Watches the tab's **exact absolute URL**. Reads `document.body.innerText` in full, writes each capture under **`snapshots/cache/`**, and rebuilds **one Markdown file** per URL from those captures in the original text order. The tab title is prefixed with `[BMXt watch]` while watching. |
| **`snapshot -unwatch [<tabId>]`** | Stops watching the tab's current URL and restores the title. The merged file is kept, and watching the same URL again continues it. |
| **`snapshot -unwatch --url <https-url>`** | Stops watching that absolute URL even if the tab is closed. |
| **`snapshot -watch-list`** | Lists watched URLs and file names. An entry whose capture mode this version does not support is shown as paused. |
| **`snapshot --open-url --store <internal\|bridge> --path <path>`** | Opens the snapshot's origin page URL in a new tab. |
| **`snapshot --open-file --store <internal\|bridge> --path <path>`** | Asks the same-PC CLI to open the snapshot Markdown with the OS default app. The extension host cannot open the file by itself. If BMXt-CLI is not running or not connected, the prompt says so. If the connected CLI is too old for feature `snapshot_file_open`, the prompt asks for an update. Bridge files that already exist on disk, including another browser's `bridge/<browser>/…` path, are opened in place. Internal-only snapshots, and files the CLI does not already have, are copied to `~/.config/bmxt/open-cache/<browser>/snapshots/` and then opened. The CLI REPL opens an existing bridge file the same way; NonInteractive `bmxt exec` still prints the Markdown. |

You can also start a save from the **tabs picker** action menu (`:snapshot`).

**Watch (opt-in):** Default off. BMXt does not auto-scroll. After watch starts, a settled scroll, or a debounced text change, BMXt reads the page's full `document.body.innerText`. Each capture is stored as Markdown under **`snapshots/cache/`**. The merged file is rebuilt from every cached capture plus the current full text, so overlapping windows keep the original before/after order even when a long page virtualizes the middle and the latest tail stays visible. Lines that left later captures stay in the merged file. Unseen virtualized history is recovered only after the user scrolls it into the page text. **`search -list --snapshot`**, **`--all`**, and **`--peers`** skip **`snapshots/cache/`**. The merged `watch-v1-body-*.md` file stays searchable. The tabs picker marks watched rows. On a tab action menu, **Start snapshot watch** / **Stop snapshot watch** submits `snapshot -watch <tabId>` or `snapshot -unwatch <tabId>`. Mixed selections start watch; watch stops only when every selected URL is already watched. CLI / `bmxt exec` cannot run watch commands.

**Storage destination** (configured in **`setting -list`**, not draft-only):

Every save writes **`bmxt_snapshots_v1`**. Disk destinations are mirrors. **`setting -reload`** overlays disk Markdown back onto the internal store (internal-only files are kept). Local **`search -list --snapshot`** reads the internal store and, when the localhost CLI is connected, that browser's CLI bridge snapshots. **`search -list --peers`** asks the CLI with **`search_query`**; the CLI searches every browser's bridge snapshots.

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

**Implementation:** **`lib/features/snapshot/`** (`snapshot-save-tab.ts`, `snapshot-markdown.ts`, `snapshot-storage.ts`, `snapshot-vault-store.ts`, `snapshot-watch-*.ts`), effects **`search_snapshot`** and **`snapshot_watch`**, config keys **`bmxt_snapshot_storage_v1`**, **`bmxt_snapshot_watch_v1`**, and **`bmxt_snapshot_watch_cache_v1`**. Cache Markdown lives under the logical path **`snapshots/cache/`** and is not listed by **`search -list --snapshot`**.

