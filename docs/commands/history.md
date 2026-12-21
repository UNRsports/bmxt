# history

<a id="history-command"></a>

### `history`

Dedicated first command for history **list**, **delete**, and ZIP backup. Cross-peer list uses **`search -list --history [--device|--peers]`** (or **`history -list …`** → same `search_list` path).

| Form | Effect |
|------|--------|
| `history -list [<pattern>] [--device <id>\|--peers]` | Local date tree via `open_plain_list` (month → day → visit). `| picker` → tree picker (open / delete / delete-range). Peers → `search_list --history`. |
| `history -delete <url…>` / `… \| history -delete` | HostEffect `history_delete_url` (local extension only) |
| `history -delete-range --from <iso\|ms> --to <iso\|ms>` | HostEffect `history_delete_range` (local extension only). Bounds are epoch ms, a `YYYY-MM-DD` date (UTC) or a date-time with `Z` / `±HH:MM`; a date-time without an offset or `--to` before `--from` is refused. |
| `history -backup` | UiAction ZIP (`manifest.json` + `history.json`). Extension-only. |
| `history -restore [--as-bookmarks]` | UiAction file picker. **Cannot rewrite** the browser history DB (`chrome.history` has no insert API). Default loads/export-shaped restore; **`--as-bookmarks`** creates bookmarks instead. Extension-only. |

Peer-side history **delete** is out of scope (CLI returns misuse / unsupported). Tree-picker keys and close: **[Picker UI — Tree pickers](picker-and-tabs.md#picker-ui)**.

