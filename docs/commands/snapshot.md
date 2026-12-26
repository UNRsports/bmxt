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
- **No in-app management yet:** The command is **`snapshot -save`** only (no edit/delete). **`search -list --snapshot`** can find saved files but does not manage them. To edit Markdown, use a filesystem destination and manage the files outside BMXt, then **`setting -reload`**.

Saved snapshots are searchable with **`search -list --snapshot`** (included in **`--all`**).

**Implementation:** **`lib/features/snapshot/`** (`snapshot-save-tab.ts`, `snapshot-markdown.ts`, `snapshot-storage.ts`, `snapshot-vault-store.ts`), effect **`search_snapshot`** for the search picker, config key **`bmxt_snapshot_storage_v1`**.

