# snapshot

<a id="snapshot"></a>

### `snapshot` (`snapshot -save`)

Save a scriptable **https** tab as a **Markdown snapshot** with **YAML frontmatter** (`title`, `url`, `savedAt`, `source: bmxt`) for **Obsidian** and similar tools. The Service Worker **`run`** for **`snapshot`** prints usage only; **`snapshot -save`** is **UI-handled** in **`bmxt-shell.tsx`**.

| Input | Effect |
|-------|--------|
| Bare **`snapshot`** + **Enter** | Prints usage and restores **`snapshot `** (continuation). Tab completes **`-save`**. |
| **`snapshot -save`** + **Enter** | Saves the **active tab of the last-focused normal browser window** (same target resolution as **`dom -list`**). |
| **`snapshot -save <tabId>`** + **Enter** | Saves the given tab id. |

You can also start a save from the **tabs picker** action menu (`:snapshot`).

**Storage destination** (configured in **`setting -list`**, not draft-only):

| Mode | Location |
|------|----------|
| **Bundled with settings** (default) | **`chrome.storage.local`** (`bmxt_snapshots_v1`) when settings are internal; **`bmxt-ui-settings/snapshots/`** under the external settings bundle when external mode is on |
| **Obsidian vault** | User-picked vault folder → **`BMXt/snapshots/`** inside the vault (independent of settings bundle path) |

**Notes:**

- **Uninstall:** With the default (bundled + internal settings), snapshots live only in **`chrome.storage.local`** and are **removed when the extension is uninstalled**. Snapshots written to an **external settings bundle** or an **Obsidian vault** remain on disk.
- **No in-app management yet:** The command surface is **`snapshot -save`** only (no edit/delete). **`search -list --snapshot`** can find saved files but does not manage them. To edit or delete, use a filesystem destination — **Obsidian vault** or **settings external** (`bmxt-ui-settings/snapshots/`) — and manage the Markdown files outside BMXt.

Saved snapshots are searchable with **`search -list --snapshot`** (included in **`--all`**).

**Implementation:** **`lib/features/snapshot/`** (`snapshot-save-tab.ts`, `snapshot-markdown.ts`, `snapshot-storage.ts`, `snapshot-vault-store.ts`), effect **`search_snapshot`** for the search picker, config key **`bmxt_snapshot_storage_v1`**.

