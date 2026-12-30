# snapshot

<a id="snapshot-ja"></a>

### `snapshot`

scriptable な **https** タブを **YAML frontmatter** 付き **Markdown snapshot**（`title` / `url` / `savedAt` / `source: bmxt` / `snapshotSpec: 1`）として保存し、**Obsidian** 等と連携できる形式にします。保存済み snapshot は store + path で開けます。**`snapshot -save`** と **`snapshot -rule-pick`** は UI 処理です。**`-watch`** · **`-unwatch`** · **`-scan`** · **`-rule-set`** · **`-rule-delete`** と **`-save --device`** は HostEffect **`snapshot_ops`** です。**`-watch-list`** · **`-rule-list`** · **`-read`** · **`-rule-candidates`** · **`-rule-preview`** は読み取り専用の HostEffect **`snapshot_query`** です。**`snapshot --open-url`** / **`--open-file`** は HostEffect **`snapshot_open`** です。

snapshot の事実の絶対パスは **`snapshot://store/path`** であり、元ページの `https` URL ではありません。元 URL は **`--open-url`** が使う参照です。

ファイル形式・ファイル名・上限・互換性の規則は **[BMXT-SNAPSHOT/1](../spec/bmxt-snapshot.md)** で定めています。

| 入力 | 動作 |
|------|------|
| 裸の **`snapshot`** + **Enter** | 利用案内を表示し **`snapshot `** に復帰（continuation）。Tab で **`-save`** · **`-watch`** · **`-unwatch`** · **`-watch-list`** · **`-scan`** · **`-read`** · **`-rule-pick`** · **`-rule-candidates`** · **`-rule-preview`** · **`-rule-set`** · **`-rule-list`** · **`-rule-delete`** · **`--open-url`** · **`--open-file`** を補完。 |
| **`snapshot -save`** + **Enter** | **直前にフォーカスした通常ウィンドウのアクティブタブ**を保存（タブ解決は **`dom -list`** と同系）。 |
| **`snapshot -save <tabId>`** + **Enter** | 指定 tabId を保存。 |
| **`snapshot -save [<tabId>] --rule <id>`** | 取得ルールが選んだテキストだけを保存する。 |
| **`snapshot -watch [<tabId>]`** | タブの **絶対 URL 完全一致** を監視する。`document.body.innerText` 全体を取り、取得ごとの全文を **`snapshots/cache/`** へ書き、それらの取得から本文の前後関係を保った **Markdown 1 ファイル** を URL ごとに組み立てる。監視中はタブ title 先頭に `[BMXt watch]` を付ける。 |
| **`snapshot -watch [<tabId>] --rule <id>`** | タブの URL を監視し、取得ルールが選んだテキストだけを取る。 |
| **`snapshot -unwatch [<tabId>]`** | タブの現在 URL の監視を止め、title を戻す。統合ファイルは残し、同じ URL を再び監視するとその続きから書く。 |
| **`snapshot -unwatch --url <https-url>`** | タブが閉じていても、その絶対 URL の監視を止める。 |
| **`snapshot -watch-list`** | 監視中の URL とファイル名を出す。この版が扱えない取得方式の登録は停止中と表示する。 |
| **`snapshot -scan [<tabId>] --up\|--down [--max <n>]`** | すでに監視中のタブで、取り込み → 100 vh スクロール → 400 ms 待ち → 再取り込みを、端に着くか位置が動かなくなるか `--max`（1–10000）に達するまで繰り返す。既定の `-watch` は自動スクロールしない。走査領域は監視ルールの先頭 `--include`、ルールが無ければ主要なスクロール領域。回数と停止理由（`edge` · `stuck` · `max`）を返す。 |
| **`snapshot -read --path <path>`** | 内部ストアにある snapshot の Markdown を表示する。`-watch-list` や snapshot 検索に出るファイル名を使う。表示は先頭 2 MB までで、それより長いファイルは `--open-file` で開く。 |
| **`snapshot -rule-pick [<tabId>]`** | タブ上に要素選択 UI を開く。保存すると `snapshot -rule-set …` を実行する。 |
| **`snapshot -rule-candidates [<tabId>]`** | タブの URL、各 `--scope` で使われる URL、安定した CSS セレクタ（最大 80 件）を一覧する。各行はセレクタ、取得サイズ、本文の抜粋をタブで区切る。 |
| **`snapshot -rule-preview [<tabId>] --include '<selector>' [--exclude '<selector>']`** | 指定したセレクタでいまのタブから取得されるテキストを表示する（先頭 2 MB まで）。保存はしない。 |
| **`snapshot -rule-set [--id <id>] --scope <exact\|path\|host\|domain> --url <https-url> --include '<selector>' [--exclude '<selector>']`** | 取得ルールを作る。`--id` があればそのルールを更新する。`--include` と `--exclude` は繰り返して指定できる。 |
| **`snapshot -rule-list`** | ルールの id、範囲、URL、取得するセレクタを一覧する。 |
| **`snapshot -rule-delete --id <id>`** | ルールを削除する。 |
| **`snapshot --open-url --store <internal\|bridge> --path <path>`** | snapshot の元ページ URL を新しいタブで開く。 |
| **`snapshot --open-file --store <internal\|bridge> --path <path>`** | 同じ PC の CLI に、OS の既定アプリで snapshot Markdown を開かせる。拡張ホストだけではファイルを開けない。BMXt-CLI が起動していない、または未接続なら、その旨をプロンプトに出す。つながっている CLI が feature `snapshot_file_open` と `file_transfer` に未対応なら更新を求める。ディスク上に既にある bridge ファイル（他ブラウザの `bridge/<browser>/…` を含む）はその場所で開く。内部だけの snapshot と、CLI にまだ無いファイルは `~/.config/bmxt/open-cache/<browser>/snapshots/` へ写してから開く。CLI の REPL も既存の bridge ファイルを同様に開く。NonInteractive の `bmxt exec` は Markdown を表示する。 |

**tabs ピッカー**のアクションメニュー（`:snapshot`）からも起動できます。選んだタブごとの `snapshot -save <tabId>` を `;` でつないで送ります。

**大きなページと転送:** snapshot 1 件には約 50 MB までの本文を保存できます。`-save` は超えた分を切り詰め、監視は統合ファイルがその大きさに達すると追記を止めます。ページが 30 秒応答しないときは、一部だけを保存せずに `-save` を失敗させます。

- 自分で実行した snapshot コマンドがページを取得したりファイルを転送したりしている間、プロンプトは進捗（ファイル名、送信済み / 全体、複数なら何件目か）を表示し、終わるまで次のコマンドを受け付けません。
- **Ctrl+C** で中断します。送信中のファイルは破棄し、完了済みのファイルは CLI bridge に残ります。内部の snapshot はどちらの場合も残ります。プロンプト窓を閉じた場合も送信中のファイルは破棄されます。
- `-watch` の自動保存や、CLI · MCP から実行された保存は、プロンプトを止めずに裏で転送します。

**監視（任意・既定オフ）:** BMXt は自動スクロールしない。その URL に旧方式の停止中の監視があるときは、`-watch` が以前のファイルを残したまま新しい監視へ置き換える。監視開始後、スクロール停止、または本文変化の debounce のあと、ページの `document.body.innerText` 全体を取る。取得ごとの全文は **`snapshots/cache/`** に Markdown として残す。統合ファイルは、保存済みの本文、新しい cache（最大 20 MB）、今回の全文から組み立て直し、長いページで途中が仮想化されて最新末尾が残っていても、重なる窓の前後関係を本文どおりに保つ。あとの取得から消えた行は統合ファイルに残す。表示していない仮想化ログは、手でスクロールするか `snapshot -scan` で全文に現れた分だけ取り込む。**`search -list --snapshot`** · **`--all`** · **`--peers`** は **`snapshots/cache/`** を検索しない。統合済み `watch-v1-body-*.md` は検索対象のまま。tabs ピッカーは監視中の行に印を出す。タブの操作一覧では **スナップショット監視を開始** / **スナップショット監視を停止** が `snapshot -watch <tabId>` または `snapshot -unwatch <tabId>` を送る。混在選択は監視を開始し、選択 URL がすべて監視中のときだけ停止する。CLI · `bmxt exec` · MCP からも、接続中のブラウザに対して同じ watch コマンドを実行できる（下記）。

**監視と BMXt 窓:** 監視が動くのは BMXt のプロンプト窓が開いている間だけ。最後のプロンプト窓を閉じると全監視を休止し、ページの監視をやめ、タイトルの `[BMXt watch]` を外し、何も保存しない。登録はブラウザを再起動しても残る。プロンプト窓を開き直すと監視を自動で再開し、その時点でページに表示されている内容を取り込む。窓を閉じている間に現れて消えた変化は記録されない。CLI bridge へのミラーは、プロンプト窓が持つ CLI への接続を使う。

**取得ルール（任意）:** 取得する内容を、選んだページ要素に絞る。`--rule <id>` を付けたときだけ使う。`--rule` のあとには、対象タブに一致するルールが範囲の狭い順に候補として出る。

- 選択 UI では、マウスを重ねた要素を強調し、ホイールか矢印キーで親・子へ移り、クリックか Enter で選ぶ。**X** で取得と除外を切り替え、Shift+ホイールでページをスクロールする。パネルには取得されるテキストのプレビューと URL 範囲（既定は `exact`）が出る。Ctrl+Enter で保存し、Esc で取り消す。選べるのは最上位の文書だけで、iframe と Shadow DOM の中は対象外。
- セレクタは引用符で囲む。`--scope` は `exact`（この URL）、`path`（このパス以下）、`host`（この origin）、`domain`（このホストとサブドメイン）。
- ルールが無い、またはタブの URL が範囲外ならエラーになる。取得する要素がページに無いときは何も取得しない。監視中はその回を見送り、title に `[BMXt watch: no match]`、`-watch-list` にその旨を出す。
- ルールを更新・削除すると、そのルールを使う監視を止める。統合ファイルは残り、同じセレクタの同じルールでだけ引き継げる。
- ルールの正本は **`bmxt_snapshot_rules_v1`** で、snapshot の保存先の **`snapshots/rules/<id>.json`** へミラーする。**`setting -reload`** で読み戻す。ルールファイルは検索しない。

**別のブラウザで実行する（`--device <id>`）:** `-rule-pick` · `--open-url` · `--open-file` 以外のサブコマンドは `--device <id>` を付けると、接続中のその Family ブラウザで実行する。CLI · `bmxt exec` · MCP の `bmxt_run` でも同じ行を使う。CLI では、接続中のブラウザが 1 台だけなら `--device` を省ける。

- 読み取り（`-watch-list` · `-rule-list` · `-read` · `-rule-candidates` · `-rule-preview`）は、search と同じく接続中の Family メンバーに応答する。`-read` と `-rule-preview` はここでも先頭 2 MB までを返し、省略したときはその旨を添える。
- 変更（`-save` · `-watch` · `-unwatch` · `-scan` · `-rule-set` · `-rule-delete`）は、受信側のブラウザでユーザーがその要求を承認するまで保留する。CLI への[一括許可](sync.md#sync-prompt-session)の対象になるが、`-rule-delete` は常に一件ずつ承認する。別のブラウザへの期限付きの許可はすべてを対象にする。受信側は実行前に Rust コアで要求を再検証する。
- 受信側のブラウザが feature `snapshot_remote` に対応している必要がある。`-scan` はさらに feature `snapshot_scan` が必要。

```text
snapshot -watch <tabId> --device <id>
snapshot -scan <tabId> --up|--down [--max <n>] --device <id>
snapshot -watch-list --device <id>
snapshot -read --path <file> --device <id>
snapshot -rule-candidates <tabId> --device <id>
snapshot -rule-preview <tabId> --include '<selector>' --device <id>
snapshot -rule-set --scope path --url <https-url> --include '<selector>' --device <id>
snapshot -unwatch <tabId> --device <id>
snapshot -watch <tabId> --rule <ruleId> --device <id>
```

**保存先**（**`setting -list`** で設定。draft 待ちではない）:

保存のたびに内部の snapshot ストア（IndexedDB **`bmxt_snapshots`**）へ書く。ディスク側はミラー。**`setting -reload`** はディスク上の Markdown を内部へ重ねる（内部だけにあるファイルは残す）。ローカルの **`search -list --snapshot`** は内部ストアに加え、localhost CLI がつながっているときはそのブラウザの CLI bridge snapshot のうち内部に無いものも読む。1 件の snapshot からは一致行を最大 100 行、パターンが空なら先頭 3 行を出す。**`search -list --peers`** は CLI へ **`search_query`** を送り、CLI は各ブラウザの bridge snapshot を検索する。

| モード | 場所 |
|--------|------|
| **設定と同梱**（既定） | 設定の保存先に追従。内部のみ、FSA の **`bmxt-ui-settings/snapshots/`**、または CLI の **`~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/`** |
| **拡張機能内のみ** | 内部ストア **`bmxt_snapshots`** のみ。ディスクへは書かない |
| **外部フォルダ**（独立） | 内部コピーに加え FSA の **`bmxt-ui-settings/snapshots/`**（Firefox 不可） |
| **CLI bridge**（独立） | 内部コピーに加え CLI bridge の **`snapshots/`** |
| **Obsidian Vault** | 内部コピーに加えユーザー指定 Vault 内 **`BMXt/snapshots/`**（FSA。設定バンドルとは独立） |

**注意:**

- **0.97.2 より前からの更新:** 以前の版で外部フォルダや Obsidian Vault に保存した snapshot はディスク上にしかない。**`setting -reload`** を一度実行して内部へ読み込む。
- **アンインストール:** 内部 snapshot は拡張機能の **IndexedDB** にあり、**拡張機能をアンインストールすると消える**。**外部設定バンドル** · **CLI bridge ディレクトリ** · **Obsidian Vault** へミラーしたものはディスク上に残る。
- **アプリ内の編集・削除は未実装。** Markdown を直したいときはファイル保存先を使い、BMXt 外で編集してから **`setting -reload`** する。
- **`--peers` で `--path` が `bridge/<他ブラウザ>/…` のヒット:** 拡張の `snapshot --open-file` は同じ PC の CLI に依頼し、CLI は `bridge/<browser>/` をすべて開ける。拡張ホストの検索は、このブラウザの内部ストアとこのブラウザの bridge 写しを読む。

保存済み snapshot は **`search -list --snapshot`**（**`--all`** に含む）で検索できます。search ピッカーでは snapshot 行の **`→`** で開き方（元ページ `snapshot --open-url …` / ファイル `snapshot --open-file …`）を選べます。

**実装:** **`lib/features/snapshot/`**（`snapshot-save-tab.ts`、`snapshot-db.ts`、`snapshot-markdown.ts`、`snapshot-storage.ts`、`snapshot-vault-store.ts`、`snapshot-watch-*.ts`、`snapshot-rule-*.ts`）、Effect **`search_snapshot`**、**`snapshot_ops`**、**`snapshot_query`**、**`snapshot_open`**、ファイル転送 **`lib/features/file-transfer/`**、設定キー **`bmxt_snapshot_storage_v1`**、**`bmxt_snapshot_rules_v1`**、ファイル · 監視登録 · watch cache を置く IndexedDB **`bmxt_snapshots`**。cache の Markdown は論理パス **`snapshots/cache/`** に置き、**`search -list --snapshot`** には出さない。

