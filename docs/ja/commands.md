# コマンド

> [`commands/`](commands/) 配下も参照。

<a id="command-line-token-model-ja"></a>

## コマンドラインのトークン仕様（第一・第二コマンド）


BMXt は **コマンドライン方式**で動作する。仕様・実装・ドキュメントでは次を徹底する。

1. **第一コマンド → 第二コマンド** — 先頭の **第一コマンド**（例: `tab`, `session`）に続き、サブコマンドやフラグ形式の **第二コマンド**（例: `-list`, `-new`）がある場合は、その順で表記・解釈する。
2. **第一・第二とも短縮形を設けない** — いずれの段でも `-list` を `-l` のように省略した別名は設けない。**Tab 補完**の対象は **正式な表記のトークン**に限る。README にある従来のトップレベル別名（例: `help`/`?`）は後方互換で残りうるが、**新規**の第一＋第二コマンド族では第一・第二いずれにも短縮を増やさない。
3. **第二コマンドが必須のときの Enter** — 第二コマンドがないと第一コマンドを実質動かせない場合、**第一コマンドだけ**で **Enter** を押すと、不足している第二コマンドの **利用案内またはプレースホルダ**を表示したうえで、プロンプトを **`第一コマンド `**（末尾に半角スペース 1 つ）に戻し、**末尾にカーソル**を置いて続きの入力を待つ。**Rust** が `msgs` + `promptPrefix` を返す（`require_second_token` / `msgs_with_prompt` 等）。TS ホストは i18n 展開と `setContinuationPrompt` のみ。Enter 用 continuation を TypeScript で新設しない（**[プロンプト意味の正本（Rust）](architecture.md#prompt-semantics-sot-ja)**・**[コマンド追加手順](architecture.md#command-add-procedure-ja)**）。

<a id="command-list-ja"></a>


### 個別仕様

| ファイル | 内容 |
|----------|------|
| [lifecycle.md](commands/lifecycle.md) | プロセスライフサイクルとセッション状態 |
| [aboutbmxt.md](commands/aboutbmxt.md) | `aboutbmxt` |
| [dom.md](commands/dom.md) | `dom` |
| [search.md](commands/search.md) | `search` |
| [bookmark.md](commands/bookmark.md) | `bookmark` |
| [history.md](commands/history.md) | `history` |
| [snapshot.md](commands/snapshot.md) | `snapshot` |
| [nav.md](commands/nav.md) | Nav モード |
| [translate.md](commands/translate.md) | `translate` |
| [setting.md](commands/setting.md) | `setting` |
| [session.md](commands/session.md) | `session` |
| [sync.md](commands/sync.md) | `sync` |
| [cli.md](commands/cli.md) | 端末 CLI peer |
| [picker-and-tabs.md](commands/picker-and-tabs.md) | ピッカー UI、`tab`、URL Lines |

## コマンド一覧


`help` または `?` で拡張内ヘルプと同内容が表示されます。概要だけ以下にまとめます。

| コマンド | 説明 |
|----------|------|
| `help` / `?` | ヘルプ |
| `aboutbmxt` | ウェルカムページを開く。**`aboutbmxt -system`** で API 機能チェック（**[`aboutbmxt`](commands/aboutbmxt.md#aboutbmxt-ja)** 参照） |
| `tutorial` | `tab -list \| picker` の対話チュートリアル（`tutorial` / `tutorial -start` / `tutorial -skip`；初回起動で自動開始）（**0.8.7 以降**） |
| `setup` / `setup --answers <ファイル>` / `setup help` | セットアップウィザード（拡張 0.96.6 以降 / CLI 0.4.0 以降）。端末で実行する: `bmxt setup`、または `bmxt` の REPL で `setup`。拡張機能のプロンプトでは案内を表示するだけ。`setup help` でマニュアル表示。**[CLI](commands/cli.md)** 参照 |
| `clear` | 画面上のログをクリア（`setting -log-export` には消した行も残る） |
| `exit` | **アクティブなターミナルセッション**を閉じる。**最後の 1 セッション**なら BMXt ウィンドウを閉じ **BMXt プロセスを終了**（永続化されたプロセス状態をすべて消去 — **[BMXt プロセスのライフサイクル](commands/lifecycle.md#bmxt-process-lifecycle-ja)** 参照） |
| `tab` | 利用可能オプションを表示し、続けて `tab `（末尾スペース付き）へ入力復元 |
| `tab -list [-url] [--device <id>\|--peers]` | 開いているタブを ID 付きプレーン一覧（`-url` で URL）。`--peers` は接続ピア横断 |
| `tab -list [-url] \| picker` | タブピッカー列を開き、検索・複数選択 `#`・バルクモードに対応 |
| `tab -list \| tab -send <deviceId> [--close]` | 一覧タブをグループ維持でピアへコピー。`--close` は open 成功した**ローカル**送信元だけ閉じる |
| `tab -send <deviceId> <url…> [--group <title>] [--close]` | 接続 Family ピアへ URL 送信。`--close` は成功したローカル元を閉じる |
| `tab -exit -list` | 当該セッションのタブピッカー列を閉じる（`group new` 含む） |
| `tab -setting -page-active --auto \| --manual` | タブピッカー：ハイライト移動時のタブ自動アクティブ化を切替（`--auto` 既定、`--manual` は Alt+↑↓）。`chrome.storage.local` に保存 |
| `tab -pin-on` / `tab -pin-off [<tabId>…] [--device <id>]` | タブをピン留め／解除（ID 省略時は操作先タブ）。パイプの受け手にもなる（`tab -list \| tab -pin-on`）。タブピッカーの操作メニューからも可（**0.97.1 以降**） |
| `tab -pull --device <id> --tab <tabId…> [--window <id>] [--before <tabId>] [--group <groupId>\|--ungroup] [--close]` | Family peer のタブをこのブラウザの指定位置に開く（http(s) のみ · 背面タブ）。`--close` を入力しない限り peer 側のタブは残す。`--close` のときは、ここで開けたタブだけを別の要求で閉じ、peer 側で承認待ちになる（BMXT-WIRE §9.1）。タブピッカーで peer のタブをローカルの行へ `move` すると、この行を組み立てる。ブラウザの窓のみ（CLI は断る） |
| `tab -activate <tabId> [--device <id>] [--focus]` | 指定タブをアクティブにする。`--focus` でウィンドウを前面へ |
| `tab -new [--window <id>] [--device <id>]` | 空白タブを開く |
| `tab -shot --device <id> --tab <n> [--quality <0-100>]` | ピアのタブの DOM 模式図 JPEG とパス一覧（MCP / LLM の視覚操作向け） |
| `tab -moveurl <url>` | 指定 URL タブがあれば前面化、なければ新規タブを開く（http/https）。 |
| `tab -nowurl` | 現在タブの URL を表示。 |
| `tab help` | `tab` のマニュアル節を表示 |
| `dom` | 利用案内を表示し、続けて `dom `（末尾スペース付き）へ入力復元（`-list` など第二トークン入力用） |
| `dom -list [--normal\|--with] [--html\|--react] [--tag] [--paths] [<pattern>]` | アクティブタブの DOM をプレーン一覧（既定 **`--normal --html`**）。任意の部分一致フィルタ。scriptable な **https** のみ。**`--paths`** で各行に DOM パスを付ける。後続の **`nav -click\|-move\|-type --path`** 向け **インベントリ** |
| `dom -list … \| picker` | DOM 読み取り専用ピッカー列（`search -list … \| picker` と同系 UI）。mode **`--normal`**／**`--with`**、flavor **`--html`**／**`--react`** |
| `dom -exit -list` | 当該セッションの DOM ピッカー列を閉じる |
| `search` | 利用案内を表示し、続けて `search ` へ入力復元（`-list`） |
| `search -list [--all\|--history\|--bookmark\|--page\|--snapshot] [--device <id>\|--peers] [<pattern>]` | 検索結果のプレーン一覧（スコープ無し時は **`--all`** 相当）。`--peers` は接続ピア横断。部分一致（v1 正規表現なし）。ヒットは絶対パス + チャンネル + インスタンス鍵ごとに別行で、所在を表示する。snapshot 1 件からは一致行を最大 100 行出す |
| `search -list … \| picker` | 検索ピッカー列。走査進捗はピッカー内表示。**→** で詳細一覧、**`[history]` / `[bookmark]`** 開き先ツリー、または **`[snapshot]`** の元ページ / ファイル |
| `search -exit -list` | 当該セッションの search ピッカー列を閉じる（走査中ならセッション job runner 経由で **`search-list`** をキャンセル） |
| `bookmark -list [--folder <id>] [--device <id>\|--peers]` | ローカル: フォルダツリー一覧（`open_plain_list`）。`| picker` で bookmark picker。ピア: `search -list --bookmark` 経路 |
| `bookmark -add` / `-folder` / `-remove` / `-move` | URL／フォルダ作成、id 指定の削除／移動（パイプ: `… \| bookmark -remove` / `… \| bookmark -move --parent <id>`） |
| `bookmark -send <deviceId> [--open\|--save\|--both]` | Family 送信: タブ open（`open_tabs`）、ブックマーク保存（`bookmarks_import`）、または両方（既定 **`--open`**） |
| `bookmark -backup` / `-restore` | ブックマークツリーの ZIP バックアップ／復元（`bmxt-browser-backup/` 配下の版付き JSON） |
| `history -list [<pattern>] [--device <id>\|--peers]` | ローカル: 日付ツリー一覧（`open_plain_list`）。`| picker` で history picker。ピア: `search -list --history` 経路 |
| `history -delete` / `-delete-range` | URL 列または時間範囲（`--from` / `--to` ISO または epoch ms）で履歴削除。パイプ: `… \| history -delete` |
| `history -backup` / `-restore [--as-bookmarks]` | ZIP エクスポート。復元は Chrome 履歴 DB を書き換えられない — 一覧読込またはブックマーク作成 |
| `nav` | 利用案内を表示し、続けて `nav `（末尾スペース付き）へ入力復元（`-enter` / `-exit` / `-windowclose` / path ops 用） |
| `nav -enter` | **Interactive** nav モード / HUD を武装（**[Nav モード](commands/nav.md#nav-mode-ja)**）。ページ上のオーバーレイは **Alt** を押すまで表示しない |
| `nav -enter --device <id> --tab <tabId>` | Family ピアのタブに対する **リモート nav**（[BMXT-WIRE/2](spec/bmxt-wire.md)）。入力はこのプロンプトに留まり、確定したテキストだけを送る（**0.97.1 以降**。**[Nav モード](commands/nav.md#nav-mode-ja)** 参照） |
| `nav -click\|-move\|-type --tab <id> --path <dotted> [--device <id>]` | **離散** path 操作（HUD なし）。`-type` は `--text` 必須。MCP / NonInteractive はこちら — `nav -enter` ではない |
| `nav -scroll --tab <id> --up\|--down [--selector <selector>] [--step <vh>] [--device <id>]` | クリックせずにページのスクロール領域を動かす。承認待ちなし。**[Nav モード](commands/nav.md#nav-mode-ja)** を参照 |
| `nav -exit` | nav モードを終了（先に Alt でオーバーレイ **OFF**） |
| `back` | 操作先アクティブタブの履歴バック（即時）。一括: `tab -list \| back` |
| `forward` | 操作先アクティブタブの履歴を進む（即時）。一括: `tab -list \| forward` |
| `reload` | 操作先アクティブタブをリロード（即時）。一括: `tab -list \| reload` |
| `close` | 操作先タブを閉じる（**y/n** 確認）。`close <tabId>` は確認なし。一括: `tab -list \| close` |
| `nav -windowclose` | **操作先タブが含まれるウィンドウ**を閉じる（**y/n** 確認。BMXt 窓は閉じない） |
| `translate` | 利用案内を表示し、続けて `translate ` へ入力復元（`-on` / `-off` / `-setting` 用） |
| `translate -on` | 翻訳アシストを有効化（nav typing 時はプロンプト下に訳プレビュー。**[`translate`](commands/translate.md#translate-ja)** 参照） |
| `translate -off` | 翻訳アシストを無効化 |
| `translate -setting` | `translate -setting ` に復帰し、`--ja-en` / `--en-ja` を案内（Tab 補完） |
| `translate -setting --ja-en` | ペア **ja-en** を保存（既定）。往復プレビュー・nav Alt 確定は英語 |
| `translate -setting --en-ja` | ペア **en-ja** を保存。往復プレビュー・nav Alt 確定は日本語 |
| `setting` | 利用案内を表示し、続けて `setting ` へ入力復元（`-list` 用） |
| `setting -list` | 現在の UI 設定をプレーン一覧 |
| `setting -list \| picker` | **設定ピッカー**列（UI 言語・外観・**保存先** internal / external / CLI bridge・**snapshot 保存先** bundled / internal / external / Obsidian Vault / CLI bridge・**Family sync** 表示名＋セットアップ案内・zip 入出力）。**適用のたびにワンショット `setting …` 行を submit して即保存** |
| `setting -set <key> <value>` | 設定を1件即保存（閉集合キー: locale／トグル／外観スカラー／ハイライト色／sync タイミング／`log-level`。画像の**クリア**は `-set`、**取込**は `setting -bg-import`） |
| `setting -log-export` | この窓のログ全体（消した行と他の端末からの活動を含む）をテキストファイルでダウンロードする。ブラウザの窓のみ（CLI は断る） |
| `setting -export` / `-import` / `-bg-import` / `-reset-default` / `-restore-setup` / `-storage` / `-pick-dir` / `-reload` / `-snapshot-storage` / `-snapshot-pick-dir` / `-sync-guide` | 設定ワンショット操作（ピッカー適用と同じ経路。**[`setting`](commands/setting.md#setting-ja)** 参照） |
| `setting -exit -list` | 当該セッションの設定ピッカー列を閉じる |
| `snapshot -save [<tabId>] [--rule <id>]` | アクティブタブ（または指定 tabId）を YAML frontmatter 付き Markdown snapshot として保存（Obsidian 連携向け）。保存先は **setting** の snapshot 保存先設定に従う。`--rule` で取得ルールが選ぶ本文だけを保存する。1 件あたり約 50 MB まで |
| `snapshot -watch [<tabId>] [--rule <id>]` | タブの絶対 URL を監視し、全文取得を `snapshots/cache/` へ残して Markdown 1 ファイルへ統合する。`--rule` で取得範囲をそのルールに限る。監視は BMXt のプロンプト窓が開いている間だけ動く |
| `snapshot -unwatch [<tabId>]` / `snapshot -unwatch --url <https-url>` | 監視を止める。統合ファイルは残す |
| `snapshot -watch-list` | 監視中の URL とファイル名を出す |
| `snapshot -scan [<tabId>] --up\|--down [--max <n>]` | 監視中タブを走査する。スクロールして待ち、端または `--max` まで取り込む |
| `snapshot -read --path <path>` | 保存済み snapshot の Markdown を表示する（先頭 2 MB まで） |
| `snapshot -rule-pick` / `-rule-candidates` / `-rule-preview` / `-rule-set` / `-rule-list` / `-rule-delete` | 取得ルールを作成 · 管理する（**[`snapshot`](commands/snapshot.md)** 参照） |
| `snapshot … --device <id>` | 接続中の別のブラウザで snapshot コマンドを実行する（`-rule-pick`・`--open-url`・`--open-file` を除く） |
| `snapshot --open-url --store <internal\|bridge> --path <path>` | snapshot の元ページ URL を開く |
| `snapshot --open-file --store <internal\|bridge> --path <path>` | 同じ PC の CLI で snapshot の Markdown ファイルを開く（CLI が無いときはその旨を表示） |
| `session` | 利用案内を表示し、続けて `session ` へ入力復元（第二トークン用。**[`session`](commands/session.md#session-ja)** 参照） |
| `session -new [name]` | 新しい **ターミナルセッション** を作成して切り替え。表示名は任意 |
| `session -list` | ターミナルセッションのプレーン一覧 |
| `session -list | picker` | プロンプト上のインライン候補（↑↓ · **Enter** / **1–9** で即時切り替え） |
| `session -switch [name]` | 表示名によるインライン候補（入力で絞り込み · **Enter** で `session -switch <name>` を挿入 · もう一度 **Enter** で実行）。`session -switch <name>` 直打ちも可 |
| `session -next` / `session -prev` | アクティブなターミナルセッションを循環 |
| `session -setting-name [name]` | 現在セッションの表示名を変更（裸コマンドは現在名をプロンプトに事前入力） |
| `sync` | 利用案内を表示し、続けて `sync ` へ入力復元（Family ローカル同期 — **[`sync`](commands/sync.md#sync-ja)**；**0.9.0 以降**） |
| `sync -setup` | **プロンプトの対話**でセットアップ（Family → 役割 → 握手コードのコピー / 保存 / 貼付 / ファイルを開く。必要なら先にパスワードを尋ねる・初回推奨） |
| `sync -connect <deviceId>` | 名簿メンバーへ再握手（役割自動・同じ対話） |
| `sync -status` | device id / Family / 名簿 / WebRTC 接続状態 |
| `sync -pair` / `sync -pair <invite>` | Family 招待表示（QR ペイロード）または参加 |
| `sync -members` | Family 名簿と発見済みデバイス |
| `sync -offer` / `sync -answer <code>` / `sync -accept <code>` | 上級向け CLI 握手（`bmxt-rtc1.`）。通常は `sync -setup` / `-connect` の対話 |
| `sync -ping <deviceId>` | 接続済みピアへ DataChannel ping |
| `sync -remote-nav [--on\|--off]` | Family ピアからのリモート nav を許可／拒否（既定 **on**。フラグなしで現在の状態を表示）（**0.97.1 以降**） |
| `sync -allow <deviceId> --dom\|--capture\|--all` | その端末に、このブラウザでの `dom -list` や `tab -shot` を許可する |
| `sync -deny <deviceId> [--dom\|--capture\|--all]` | その読み取り許可を取り消す（既定 `--all`） |
| `sync -setname <name>` | Family の表示名を設定する |
| `sync -audit` | BMXt-gate の監査記録。受信の判定 · 承認 · 却下を新しい順に 50 件（記号のみ。**[監査記録](commands/sync.md#sync-audit-ja)**） |
| `password -status` / `-set` / `-unlock` / `-lock` / `-change` / `-session 5\|15` / `-join` / `-purge-legacy` / `-reset` | パスワード金庫（todo §37）。パスワードは引数で受け取らず、専用のパスワード欄で尋ねる（**[`password`](commands/sync.md#password)** を参照） |
| `session <n>` | ターミナルセッション番号 **n**（1 始まり）へ切り替え |
| `close` / `c <tabId>` | タブを ID 指定で閉じる（確認なし） |
| `close` / `c`（パイプ） | `tab -list` のパイプ入力から列挙されたタブをすべて閉じる（**パイプ** 参照） |
| `back` / `forward` / `reload`（パイプ） | 同じ producer → 列挙タブの一括バック／進む／リロード |
| `group new` / `group new <tabId> …` | タブグループ作成 — タブ ID なしは対話的タブピッカー、ID 列挙ありは非対話 |
| `move --window <id> […]` | タブ移動（パイプまたは ID 列挙）。任意で `--before-tab`、`--group`（宛先グループ参加）、`--ungroup`、または **`--as-group <gid>…`**（Chrome タブグループを単位移動・`chrome.tabGroups.move`。`--group` / `--ungroup` と併用不可） |
| `new-window […]` | タブを新規ウィンドウへ（パイプまたは ID 列挙）。任意の **`--as-group <gid>…`** でグループを維持（`tabGroups.move` を逐次） |

**複合コマンド（`&&` / `||` / `;`）:** 1 行に **`&&`**・**`||`**・**`;`** で複数コマンドを並べる（クォート内と `\&&` / `\||` / `\;` は演算子にしない）。**左から順**に実行し、シェル同様に短絡する（**`&&`** は終了状態 **0** のときのみ次へ、**`||`** は非 0 のときのみ、**`;`** は常に）。各セグメントは数値の **exit status** を返す（0 = 成功、usage/parse = 2、不明コマンド = 127、その他失敗 = 1）。continuation のみの入力（裸の `dom` 等）や対話ピッカー（`<list> | picker`、裸の `session -switch`、裸の `session -setting-name`）は compound 行に含められない。ピッカー列は **`<list> | picker`** で開く。

**パイプ（`|`）:** 各リスト演算子セグメント内（または単独行）で **producer** と consumer を **`|`** で連結。producer: プレーン **`tab -list`**（他 `-list` も可）、または **`tab:`** / **`tab::{語句}`** で選んだ **`#t:<id>…` チップ**。例: **`tab -list | close`**、**`#t:12 #t:34 | back`**。段間は **`bmxtRule`**（**`bmxt-rule/1`**）。consumer（**`pipe/consumers/registry.ts`**）: **`picker`**（producer の **`ListResult`** からピッカー）、**`open`** / **`open --window`** / **`open --into-window`** / **`open --into-group`**（URL）、**`jump`**（`page.open` / `search.hit` / `dom.node`）、**`move`** / **`new-window`**（タブ）、**`back`** / **`forward`** / **`reload`** / **`close`** / **`c`**（**`page.open`**）、**`tab -send <deviceId>`**（Family open）、**`bookmark -remove`** / **`bookmark -move`** / **`bookmark -send`**、**`history -delete`**。種別不一致・未対応は終了状態 **1** と **stderr**。search / DOM / session / setting の Save・Cancel / タブ move·group·new-window のピッカー Enter は同じ型付き行を組み立て **`submitLine`** に再入場する（CUI 同等化）。

**タブチップ（`tab:`）:** **`tab:`** で開いているタブ候補（ファビコン＋タイトル）。選択で **`#t:<id>`** チップに置換し、**候補は閉じる**。チップが1つのとき **Enter** でそのタブをアクティブ（ウィンドウもフォーカス）。2つ以上でパイプなしの Enter はエラー（一括操作は **`|`**）。追加選択は Enter 前に **半角スペース** で候補再表示。**`|` のあと Tab** でパイプ先候補（**`picker`** / **`open`** / **`jump`** / **`back`** / **`forward`** / **`reload`** / **`close`** / **`c`** / **`tab`**）。タイトル絞込は **`tab:{語句}`** またはスペース後の語句、URL は **`tab::{語句}`**。その後 **`#t:… | back`** / **`reload`** などでパイプ。末尾の未完成 **`tab:`** はパイプ実行時に無視される。

**リダイレクト（`>` / `>>` / `2>` / `2>>`）:** セグメント内で **stdout**（`>` / `>>`）または **stderr**（`2>` / `2>>`）を **null シンク**（**`null`** または **`/dev/null`**）へだけ向けられる（クォート内と `\>` は演算子にしない）。向けたチャネルはターミナルログから捨てる。それ以外のターゲットは拒否（終了状態 **2**）。OS パスへの書き込みは対象外。

**BMXt POSIX Profile:** BMXt は IEEE Std 1003.1 シェルの完全実装ではない。対話ターミナルは文書化されたプロファイルに従う（argv 風セグメント、数値 exit status **0 / 1 / 2 / 127** · `EXIT_*` 定数のみ、stdout/stderr チャネル、**閉じた** producer/consumer レジストリ + **`bmxtRule`** 付き `|`、リスト演算子 **`&&` / `||` / `;`**、null シンクリダイレクト、compound/pipe 用 **`CommandEntry`** レジストリ）。background コマンドは Service Worker **`RUN_CMD`** にフォールバック（`SessionPatch.appendLog` は `channel` 可）。**端末 CLI（`bmxt` / `bmxt exec`）も同一の I/O 意味**（UTF-8 行の完了バッファ → OS FD / IPC）。todo §13–§15 · [`_context/cli-peer/CONTRACT.md`](../../_context/cli-peer/CONTRACT.md)。配信は当面完了バッファ。

**追加時の規律（todo §15）:** (1) exit は `EXIT_*` のみ · (2) 成功→stdout / 診断→stderr · (3) picker / TUI / ask は **Interactive** のみ · (4) CLI は **`CommandIo`**（`pnpm run check:cli-command-io`）· (5) パイプは閉じた consumer / `bmxtRule` のみ。チェックリスト: [`shared/manifest/templates/new-command.checklist.md`](../../shared/manifest/templates/new-command.checklist.md)。

対象外: ジョブ制御、サブシェル、コマンド置換、OS パス redirect、外部プロセス起動。

**補足 — `clear` と `exit` とウィンドウを閉じる操作:** `clear` は **アクティブなターミナルセッションの画面ログだけ**を消します。**BMXt ウィンドウを閉じる**（×）または **最後の 1 セッション**で **`exit`** すると、**UI 上のセッション／ピッカー状態を破棄**し、Service Worker が **旧プロセス用 storage キーを掃除**します。**コマンド履歴は保持**され、**`reset-bmxt`** ショートカットを使ったときだけ消えます。**`exit`**（複数セッション）はアクティブなセッションだけを除去し、別セッションへ切り替えます。詳細は **[BMXt プロセスのライフサイクル](commands/lifecycle.md#bmxt-process-lifecycle-ja)** と **[ターミナルセッション状態](commands/lifecycle.md#terminal-session-state-ja)**。

