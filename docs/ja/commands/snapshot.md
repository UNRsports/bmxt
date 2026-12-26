# snapshot

<a id="snapshot-ja"></a>

### `snapshot`

scriptable な **https** タブを **YAML frontmatter** 付き **Markdown snapshot**（`title` / `url` / `savedAt` / `source: bmxt`）として保存し、**Obsidian** 等と連携できる形式にします。保存済み snapshot は store + path で開けます。**`snapshot -save`** は UI 処理です。**`snapshot -watch`** / **`-unwatch`** / **`-watch-list`** は HostEffect **`snapshot_watch`** です。**`snapshot --open-url`** / **`--open-file`** は HostEffect **`snapshot_open`** です。

snapshot の事実の絶対パスは **`snapshot://store/path`** であり、元ページの `https` URL ではありません。元 URL は **`--open-url`** が使う参照です。

| 入力 | 動作 |
|------|------|
| 裸の **`snapshot`** + **Enter** | 利用案内を表示し **`snapshot `** に復帰（continuation）。Tab で **`-save`** · **`-watch`** · **`-unwatch`** · **`-watch-list`** · **`--open-url`** · **`--open-file`** を補完。 |
| **`snapshot -save`** + **Enter** | **直前にフォーカスした通常ウィンドウのアクティブタブ**を保存（タブ解決は **`dom -list`** と同系）。 |
| **`snapshot -save <tabId>`** + **Enter** | 指定 tabId を保存。 |
| **`snapshot -watch [<tabId>]`** | タブの **絶対 URL 完全一致** を監視する。ページ事実を測り **`full-document`** か **`viewport-stitch`** を選ぶ。URL ごとに **Markdown 1 ファイル**。監視中はタブ title 先頭に `[BMXt full]` または `[BMXt view]` を付ける。 |
| **`snapshot -unwatch [<tabId>]`** | タブの現在 URL の監視を止め、title を戻す。統合ファイルと断片キャッシュは残す。 |
| **`snapshot -unwatch --url <https-url>`** | タブが閉じていても、その絶対 URL の監視を止める。 |
| **`snapshot -watch-list`** | 監視中の URL、取得手法、ファイル名を出す。 |
| **`snapshot --open-url --store <internal\|bridge> --path <path>`** | snapshot の元ページ URL を新しいタブで開く。 |
| **`snapshot --open-file --store <internal\|bridge> --path <path>`** | 同じ PC の CLI に、OS の既定アプリで snapshot Markdown を開かせる。拡張ホストだけではファイルを開けない。BMXt-CLI が起動していない、または未接続なら、その旨をプロンプトに出す。つながっている CLI が feature `snapshot_file_open` に未対応なら更新を求める。ディスク上に既にある bridge ファイル（他ブラウザの `bridge/<browser>/…` を含む）はその場所で開く。内部だけの snapshot と、CLI にまだ無いファイルは `~/.config/bmxt/open-cache/<browser>/snapshots/` へ写してから開く。CLI の REPL も既存の bridge ファイルを同様に開く。NonInteractive の `bmxt exec` は Markdown を表示する。 |

**tabs ピッカー**のアクションメニュー（`:snapshot`）からも起動できます。

**監視（任意・既定オフ）:** BMXt は自動スクロールしない。各走査は、対象スクローラまたは文書にいま載っているテキストを取る。画面外でも DOM に残っていれば含む。**`full-document`** は、その載っているテキストがページ全体だと証明できた状態。**`viewport-stitch`** は全文可否を証明できない状態（仮想リストなど）で、取得自体は viewport に限らない。ユーザーがスクロールして新たに載った文字を足す。断片は snapshot ディレクトリの **`watch-cache/<urlhash>/`** に置き、**`search -list --snapshot`** には出さない。統合ファイルは包含 · 共通接頭 · 重なりで更新し、同じ会話を再追記しない。載っているテキストは見た目の順でつなぎ、前の発言へ戻る走査は分割してから統合する。断片は **`-unwatch`** のあとも残す。DOM に無い仮想化ログは復元しない。tabs ピッカーは監視中の行に取得手法を出す。タブの操作一覧では **スナップショット監視を開始** / **スナップショット監視を停止** が `snapshot -watch <tabId>` または `snapshot -unwatch <tabId>` を送る。混在選択は監視を開始し、選択 URL がすべて監視中のときだけ停止する。CLI / `bmxt exec` では watch コマンドを実行できない。Firefox で https のサイトアクセスが外れているときは、ページを読めないため監視を開始しない。一時アドオンでは about:addons に切替が無い。BMXt のツールバーボタンか Alt+Shift+C で許可し、`aboutbmxt -system` で scripting + https host が ok になったことを確認してから再度実行する。

**保存先**（**`setting -list`** で設定。draft 待ちではない）:

保存のたびに **`bmxt_snapshots_v1`** へ書く。ディスク側はミラー。**`setting -reload`** はディスク上の Markdown を内部へ重ねる（内部だけにあるファイルは残し、内部の `savedAt` が新しいときは古いディスク写しで置き換えない）。ローカルの **`search -list --snapshot`** は内部ストアに加え、localhost CLI がつながっているときはそのブラウザの CLI bridge snapshot も読む。**`search -list --peers`** は CLI へ **`search_query`** を送り、CLI は各ブラウザの bridge snapshot を検索する。

CLI bridge への書き込み（背景で動く監視走査を含む）は、開いている BMXt プロンプト窓が持つ Family 接続を使う。背景はその窓へ書き込みを依頼する。プロンプト窓が閉じているときは内部保存だけが成功し、ディスクミラーは書き込み失敗を返す。

| モード | 場所 |
|--------|------|
| **設定と同梱**（既定） | 設定の保存先に追従。内部のみ、FSA の **`bmxt-ui-settings/snapshots/`**、または CLI の **`~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/`** |
| **拡張機能内のみ** | **`bmxt_snapshots_v1`** のみ。ディスクへは書かない |
| **外部フォルダ**（独立） | 内部コピーに加え FSA の **`bmxt-ui-settings/snapshots/`**（Firefox 不可） |
| **CLI bridge**（独立） | 内部コピーに加え CLI bridge の **`snapshots/`** |
| **Obsidian Vault** | 内部コピーに加えユーザー指定 Vault 内 **`BMXt/snapshots/`**（FSA。設定バンドルとは独立） |

**注意:**

- **アンインストール:** 内部 snapshot は **`chrome.storage.local`** にあり、**拡張機能をアンインストールすると消える**。**外部設定バンドル** · **CLI bridge ディレクトリ** · **Obsidian Vault** へミラーしたものはディスク上に残る。
- **アプリ内の編集・削除は未実装。** Markdown を直したいときはファイル保存先を使い、BMXt 外で編集してから **`setting -reload`** する。
- **`--peers` で `--path` が `bridge/<他ブラウザ>/…` のヒット:** 拡張の `snapshot --open-file` は同じ PC の CLI に依頼し、CLI は `bridge/<browser>/` をすべて開ける。拡張ホストの検索は、このブラウザの内部ストアとこのブラウザの bridge 写しを読む。

保存済み snapshot は **`search -list --snapshot`**（**`--all`** に含む）で検索できます。search ピッカーでは snapshot 行の **`→`** で開き方（元ページ `snapshot --open-url …` / ファイル `snapshot --open-file …`）を選べます。

**実装:** **`lib/features/snapshot/`**（`snapshot-save-tab.ts`、`snapshot-markdown.ts`、`snapshot-storage.ts`、`snapshot-vault-store.ts`、`snapshot-watch-*.ts`）、Effect **`search_snapshot`** と **`snapshot_watch`**、設定キー **`bmxt_snapshot_storage_v1`**、**`bmxt_snapshot_watch_v1`**、**`bmxt_snapshot_watch_fragments_v1`**。断片 Markdown は **`bmxt_snapshot_watch_fragments_v1`** に置き、ディスクミラーがあるときは snapshot ディレクトリの **`watch-cache/`** にも書く。どちらも **`search -list --snapshot`** には出さない。

