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

| モード | 場所 |
|--------|------|
| **設定と同梱**（既定） | 設定が内部のとき **`chrome.storage.local`**（`bmxt_snapshots_v1`）；外部モードのとき外部設定バンドル内 **`bmxt-ui-settings/snapshots/`** |
| **Obsidian Vault** | ユーザー指定 Vault → Vault 内 **`BMXt/snapshots/`**（設定バンドルとは独立） |

**注意:**

- **アンインストール:** 既定（設定と同梱＋設定が内部）では snapshot は **`chrome.storage.local`** のみにあり、**拡張機能をアンインストールすると消える**。**設定の外部モード**や **Obsidian Vault** へ書いたものはディスク上に残る。
- **アプリ内の管理機能は未実装:** コマンドは **`snapshot -save`** のみ（編集・削除なし）。**`search -list --snapshot`** は検索のみで管理はしない。編集・削除したい場合は **Obsidian Vault** または **設定の外部モード**（`bmxt-ui-settings/snapshots/`）などファイルとして触れる保存先にし、BMXt 外で Markdown を管理する。

保存済み snapshot は **`search -list --snapshot`**（**`--all`** に含む）で検索できます。

**実装:** **`lib/features/snapshot/`**（`snapshot-save-tab.ts`、`snapshot-markdown.ts`、`snapshot-storage.ts`、`snapshot-vault-store.ts`）、search 用 Effect **`search_snapshot`**、設定キー **`bmxt_snapshot_storage_v1`**。

