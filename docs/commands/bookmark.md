# bookmark

<a id="bookmark-command"></a>

### `bookmark`

Dedicated first command for bookmark **CRUD**, Family send, and local ZIP backup/restore. Discovery across peers still uses **`search -list --bookmark [--device|--peers]`** (or **`bookmark -list --peers`**, which reuses the same `search_query` path).

| Form | Effect |
|------|--------|
| `bookmark -list [--folder <id>] [--device <id>\|--peers]` | Local folder tree via `open_plain_list` (`bookmark.folder` / `bookmark.item`). `| browse` → tree picker (open / remove / move / send). Peers → `search_list --bookmark`. |
| `bookmark -add <url> [--title …] [--parent <id>]` | HostEffect `bookmark_create` (on a connected peer from CLI → **`bookmarks_ops`**) |
| `bookmark -folder <title> [--parent <id>]` | HostEffect `bookmark_create_folder` (CLI → **`bookmarks_ops`**) |
| `bookmark -remove <id…>` / `… \| bookmark -remove` | HostEffect `bookmark_remove` (pipe needs `bookmarkId` on `bookmark` / `bookmark.folder` rows; CLI → **`bookmarks_ops`**) |
| `bookmark -move <id…> --parent <id> [--index n]` / pipe | HostEffect `bookmark_move` (CLI → **`bookmarks_ops`**) |
| `bookmark -send <deviceId> [--open\|--save\|--both] …` / pipe | UiAction `sync_bookmark_send`. **`--open`** → peer `open_tabs` (default). **`--save`** → peer `bookmarks_import`. **`--both`** runs both (reports each side). Picker send mode picks the same flags, then a peer. |
| `bookmark -backup` / `bookmark -restore` | UiAction ZIP under `bmxt-browser-backup/` (`manifest.json` + `bookmarks.json`). Restore recreates via `bookmarks.create`. Extension-only (not on CLI). |

`tab -send` remains **URL open only**. Use **`bookmark -send`** when the peer should also store bookmarks. Tree-picker keys and close: **[Picker UI — Tree pickers](picker-and-tabs.md#picker-ui)**.

