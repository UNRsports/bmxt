# bookmark

<a id="bookmark-command-ja"></a>

### `bookmark`

ブックマークの **CRUD**、Family 送信、ローカル ZIP バックアップ／復元用の第一コマンド。ピア横断の発見は引き続き **`search -list --bookmark [--device|--peers]`**（または同じ `search_query` 経路の **`bookmark -list --peers`**）。

| 形式 | 効果 |
|------|------|
| `bookmark -list [--folder <id>] [--device <id>\|--peers]` | ローカルは `open_plain_list` のフォルダツリー（`bookmark.folder` / `bookmark.item`）。`| browse` → ツリー picker（open / remove / move / send）。ピアは `search_list --bookmark`。 |
| `bookmark -add <url> [--title …] [--parent <id>]` | HostEffect `bookmark_create`（CLI から接続ピアへは **`bookmarks_ops`**） |
| `bookmark -folder <title> [--parent <id>]` | HostEffect `bookmark_create_folder`（CLI → **`bookmarks_ops`**） |
| `bookmark -remove <id…>` / `… \| bookmark -remove` | HostEffect `bookmark_remove`（パイプは `bookmark` / `bookmark.folder` 行の `bookmarkId` が必要。CLI → **`bookmarks_ops`**） |
| `bookmark -move <id…> --parent <id> [--index n]` / パイプ | HostEffect `bookmark_move`（CLI → **`bookmarks_ops`**） |
| `bookmark -send <deviceId> [--open\|--save\|--both] …` / パイプ | UiAction `sync_bookmark_send`。**`--open`** → ピア `open_tabs`（既定）。**`--save`** → ピア `bookmarks_import`。**`--both`** は両方（各側を報告）。ピッカーの send モードも同じフラグ → ピア選択。 |
| `bookmark -backup` / `bookmark -restore` | UiAction ZIP（`bmxt-browser-backup/` 配下、`manifest.json` + `bookmarks.json`）。復元は `bookmarks.create` で再作成。拡張のみ（CLI 非対応）。 |

`tab -send` は **URL を開くだけ**。ピア側にもブックマークを残すときは **`bookmark -send`** を使う。ツリーピッカーのキーと閉じ方: **[ピッカー UI — ツリーピッカー](picker-and-tabs.md#picker-ui-ja)**。

