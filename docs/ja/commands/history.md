# history

<a id="history-command-ja"></a>

### `history`

履歴の **一覧**・**削除**・ZIP バックアップ用の第一コマンド。ピア横断一覧は **`search -list --history [--device|--peers]`**（または同じ `search_list` 経路の **`history -list …`**）。

| 形式 | 効果 |
|------|------|
| `history -list [<pattern>] [--device <id>\|--peers]` | ローカルは `open_plain_list` の日付ツリー（月→日→訪問）。`| picker` → ツリー picker（open / delete / delete-range）。ピアは `search_list --history`。 |
| `history -delete <url…>` / `… \| history -delete` | HostEffect `history_delete_url`（拡張ローカルのみ） |
| `history -delete-range --from <iso\|ms> --to <iso\|ms>` | HostEffect `history_delete_range`（拡張ローカルのみ）。範囲はエポックミリ秒、`YYYY-MM-DD` の日付（UTC）、または `Z` / `±HH:MM` 付きの日時。オフセットの無い日時と、`--to` が `--from` より前の指定は断る。 |
| `history -backup` | UiAction ZIP（`manifest.json` + `history.json`）。拡張のみ。 |
| `history -restore [--as-bookmarks]` | UiAction ファイル選択。ブラウザ履歴 DB は **書き換え不可**（`chrome.history` に insert API なし）。既定は export 形の読込；**`--as-bookmarks`** はブックマーク作成。拡張のみ。 |

ピア側の履歴 **削除** は対象外（CLI は misuse / unsupported）。ツリーピッカーのキーと閉じ方: **[ピッカー UI — ツリーピッカー](picker-and-tabs.md#picker-ui-ja)**。

