# search

<a id="search-command-ja"></a>

### `search`


- **`search` 単体 + Enter** で利用案内を表示し、**`search `** へ復帰する。
- **`search -list` のみ**（末尾スペースなし）+ **Enter** → **`search -list `** に復帰（continuation）。**`search -list `** + **Enter** → 横断検索 **`--all`** を **プレーン**出力（**`RUN_CMD`** → **`search_list`**）。ピッカー列は **`search -list … | picker`**。
- **`search -list [--all|--history|--bookmark|--page|--snapshot] [--device <id>|--peers] [<pattern>]`**（プレーン）は **`search.hit`** 行を **`-list` レジストリ**で出力。**`search -list … | picker`** は search ピッカー列を開く。**`--all`** は picker ジョブ内で全 effect スコープを**並行**実行します。**`--history`** / **`--bookmark`** の繰り返し走査はプロセス内メモリキャッシュ（`search-cache-store`）を利用することがあります。**`--page`** は開いている **https** タブをライブ走査します（上限付き並行は **`page-scan-pool.ts`**）。**`--snapshot`** は保存済み Markdown snapshot を検索します（**[`snapshot`](snapshot.md#snapshot-ja)** 参照）。localhost CLI がつながっているときは、内部に無い CLI bridge の写しも対象です。snapshot 1 件からは一致行を最大 100 行、パターンが空なら先頭 3 行を出します。`snapshots/cache/` の監視取得と取得ルールは検索しません。ヒットの同一性は、事実の絶対パス、チャンネル（`page` / `history` / `bookmark` / `snapshot`）、インスタンス鍵（`tabId`、`lastVisitTime`、`bookmarkId` と登録名・登録日、snapshot の store+path）の順です。同じ URL でもチャンネルごとに別行です。同じ URL のブックマークが複数あれば別行です。snapshot の絶対パスは `snapshot://…` であり、元ページの `https` URL ではありません。プレーン行とピッカーは、そのヒットの **所在** も示します（開いているタブ、閲覧履歴（分かれば訪問時刻）、ブックマーク（名前と登録日）、内部 snapshot、CLI bridge）。**`--peers`** の行は端末名も出します。**`--peers`** は CLI へ **`search_query`** を送り、CLI は自分が保管する bridge snapshot を検索します。picker の進捗行は rAF バッチで集約し、結果到着時に非表示になります。**0.8.4 以降:** **`--page`** ヒットは ListResult の **`pageMatchesJson`**（`search-page-matches-list-field.ts`）で細分化マッチを渡し、ピッカーからのページ内ジャンプ／スクロールを安定化。
- **Google スプレッドシート（`--page`）:** 開いている **`docs.google.com/spreadsheets/…`** タブは Sheets 専用コレクタ（`page-extract/sheets/`）で走査し、ヒットは **セル単位**（A1 形式）。ピッカー詳細行の **Enter**／プレビューで該当セルへジャンプ（`navigate-sheets-to-cell.ts`）。日本語など非 ASCII の針も通常ページと同じ部分一致経路（ロケール専用の別経路はない）。
- プロンプトの **`Ctrl+C`** または **`search -exit -list`** で、当該セッションの走査中 **`search-list`** ジョブをキャンセルできる（**[ジョブ実行](../architecture.md#job-execution-ja)**）。
- 結果一覧で **`[snapshot]`** 行の **`→`** は、元ページを開くか snapshot ファイルを開くかの選択へ進む。**`→`** は、**page** ヒットでそのタブが開いており細分化ヒットがある行だけ **詳細一覧** へ。**`[history]`** / **`[bookmark]`** 行は **開き先** へ。元 URL が開いていても history / bookmark / snapshot 行を開タブ扱いしない。**`←`** / **`Esc`** で 1 段戻る。結果行の **`Enter`** は新規タブ（または page ジャンプ）。詳細行の **`Enter`** はタブ前面化して該当箇所へスクロール（Sheets ならセルへジャンプ）。開き先行の **`Enter`** で選択先へ開く。snapshot 動作行の **`Enter`** は `snapshot --open-url` または `snapshot --open-file` を送る。
- **`--auto` page-active:** **`↑` / `↓`**（および **`j` / `k`**）で開き済み結果行と詳細のページ内ヒットをハイライト移動時にプレビュー（詳細は debounce を長くし、温めた Range セッションを再利用して GitHub 級 DOM でも固まりにくくする）。**`Enter`** は従来どおりジャンプ／前面化。
- **開き済みタブ行のみ:** **`Ctrl+↑` / `Ctrl+↓`** で URL が既に開いている行だけジャンプ（リストはアニメーションスクロール）。**`--auto`** page-active ではジャンプごとにプレビュー。
- **`Alt+↑` / `Alt+↓`**（**`--manual`** page-active のみ）: 通常の **`↑`/`↓`** ハイライトを変えず、背面タブをプレビュー。
- **詳細バー**（search ピッカー表示中のプロンプト下ステータス列）: キャレットが **行末** のとき **`→`** でバーを選択、**`←`** でプロンプトへ、**`Tab`** / **`Shift+Tab`** で詳細バーを循環、**`Alt`** で **`--auto` / `--manual`** page-active を切替（**`chrome.storage.local`** に保存）、詳細バーから **`→`** で search ピッカー列へ。開き済みタブの結果行には **ファビコン** を表示（取得可能な場合）。
- パターンの扱いは `dom` と同様（大文字小文字を区別しない部分一致、v1 は正規表現なし、ASCII 引用符の除去）。**`search -list … --page`** は非破棄の **https** タブを**実行時に**走査する（タブごとの可視 `innerText`、Sheets タブはセル文字。**search キャッシュには本文を保存しない**）。宣言済みの必須 https **`host_permissions`** を使う（`chrome://extensions` でサイトアクセスをオフにしている場合は再有効化）。

