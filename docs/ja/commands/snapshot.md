# snapshot

<a id="snapshot-ja"></a>

### `snapshot`（`snapshot -save`）

scriptable な **https** タブを **YAML frontmatter** 付き **Markdown snapshot**（`title` / `url` / `savedAt` / `source: bmxt`）として保存し、**Obsidian** 等と連携できる形式にします。Service Worker の **`run`** は usage のみ；**`snapshot -save`** は **`bmxt-shell.tsx`** が UI 処理します。

| 入力 | 動作 |
|------|------|
| 裸の **`snapshot`** + **Enter** | 利用案内を表示し **`snapshot `** に復帰（continuation）。Tab で **`-save`** を補完。 |
| **`snapshot -save`** + **Enter** | **直前にフォーカスした通常ウィンドウのアクティブタブ**を保存（タブ解決は **`dom -list`** と同系）。 |
| **`snapshot -save <tabId>`** + **Enter** | 指定 tabId を保存。 |

**tabs ピッカー**のアクションメニュー（`:snapshot`）からも起動できます。

**保存先**（**`setting -list`** で設定。draft 待ちではない）:

保存のたびに **`bmxt_snapshots_v1`** へ書く。ディスク側はミラー。**`setting -reload`** はディスク上の Markdown を内部へ重ねる（内部だけにあるファイルは残す）。ローカルの **`search -list --snapshot`** は内部ストアに加え、localhost CLI がつながっているときはそのブラウザの CLI bridge snapshot も読む。**`search -list --peers`** は CLI へ **`search_query`** を送り、CLI は各ブラウザの bridge snapshot を検索する。

| モード | 場所 |
|--------|------|
| **設定と同梱**（既定） | 設定の保存先に追従。内部のみ、FSA の **`bmxt-ui-settings/snapshots/`**、または CLI の **`~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/`** |
| **拡張機能内のみ** | **`bmxt_snapshots_v1`** のみ。ディスクへは書かない |
| **外部フォルダ**（独立） | 内部コピーに加え FSA の **`bmxt-ui-settings/snapshots/`**（Firefox 不可） |
| **CLI bridge**（独立） | 内部コピーに加え CLI bridge の **`snapshots/`** |
| **Obsidian Vault** | 内部コピーに加えユーザー指定 Vault 内 **`BMXt/snapshots/`**（FSA。設定バンドルとは独立） |

**注意:**

- **アンインストール:** 内部 snapshot は **`chrome.storage.local`** にあり、**拡張機能をアンインストールすると消える**。**外部設定バンドル** · **CLI bridge ディレクトリ** · **Obsidian Vault** へミラーしたものはディスク上に残る。
- **アプリ内の管理機能は未実装:** コマンドは **`snapshot -save`** のみ（編集・削除なし）。**`search -list --snapshot`** は検索のみで管理はしない。Markdown を直したいときはファイル保存先を使い、BMXt 外で編集してから **`setting -reload`** する。

保存済み snapshot は **`search -list --snapshot`**（**`--all`** に含む）で検索できます。

**実装:** **`lib/features/snapshot/`**（`snapshot-save-tab.ts`、`snapshot-markdown.ts`、`snapshot-storage.ts`、`snapshot-vault-store.ts`）、search 用 Effect **`search_snapshot`**、設定キー **`bmxt_snapshot_storage_v1`**。

