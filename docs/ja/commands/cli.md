# cli

<a id="terminal-cli-peer-ja"></a>

### 端末 CLI peer（`hosts/cli`）

**現状（todo §10–§21）:** **[`hosts/cli/`](../../../hosts/cli/README.md)** の Rust 専用 Family peer バイナリ **`bmxt`** が、拡張と同じ **WebRTC DataChannel バス**（host ICE · `bmxt-rtc1.`）でつながる。ネイティブメッセージング / CDP は使わない。拡張と同一の **BMXt POSIX Profile** I/O（todo §13）· **`bmxt exec`** ワンショット（todo §14）· stdio **MCP ファサード** **`bmxt mcp`**（同じ `/v1/exec`）· 追加時ゲート（todo §15）· bookmark / history / ブラウザ間送信パリティ（todo §16）· peer **`aboutbmxt` / `dom` / `nav`** の RPC（todo §17）· 独立 ratatui picker（todo §18）· コマンド正本 + 任意 **`--focus`**（todo §19）· メイン画面候補メニュー（todo §20）· **接続ホスト daemon** + **`bmxt system` プロセス管理**（todo §21 — door 所有者として推奨。REPL 終了でトンネルを落とさない。MCP／クライアントは daemon 寿命管理と分けて一覧する）。

| 項目 | 現状 |
|------|------|
| **セットアップ（`bmxt setup`）** | Anaconda 風のハブ／スポーク型 TUI（todo §33）。Family 作成（未参加時）→ 接続ホスト（daemon があれば利用、なければこのプロセスが door を持つ）→ ブラウザ拡張機能 → 設定送信 → 任意項目（ログイン時の daemon 自動起動 · Cursor MCP 設定 · 回答ファイル保存）。ブラウザは表示された **`http://127.0.0.1:17653/setup#c=…`**（5 分間有効・1 回限り）を **BMXt 拡張機能が入ったブラウザ**で開く（`o` で既定ブラウザ起動。既定ブラウザに拡張機能が無ければ URL を手動で開く）。ページと端末に同じ **6 桁の確認コード**が出たら端末で **`y`** で承認。拡張機能は Family に参加し、ページのボタンでプロンプト窓を開くと WebRTC で接続される。設定送信は **ブラウザ側の UI 設定をすべて上書き**する（10 分間の受け入れ期間内・1 回限り・上書き前の設定は拡張内にバックアップ）。**初回利用時の実行を推奨**。最初の画面で言語（日本語 / English）を選ぶ。CLI の UI 言語として保存し、設定送信でブラウザにも渡る（ハブの「**言語**」で変更可）。「**ブラウザを追加**」でブラウザを 1 台ずつ追加できる（同じページと 6 桁コード → 承認直後にそのブラウザへ設定を送るか選択。`a` でさらに追加、最終画面からも可）。Family 参加済みならハブはこの項目から始まる。最初のブラウザへの設定送信が残っている間は先に「実行」する（受付は同時に 1 件）。REPL からも **`setup`**（`setup --answers <ファイル>`）で起動でき、REPL の接続ホストをそのまま使う。`setup` は bmxt-core のコマンドでもあり、Tab で `setup` / `--answers` / `help` を補完し、`setup help`（`help` にも掲載）でマニュアルを表示する。拡張機能のプロンプトと `bmxt exec` では案内のみ（exit 1）。古い拡張機能（`setup_session` / `settings_apply` 非対応）は警告して送信をスキップ。セットアップページが使えない場合（拡張機能が古い・権限不足）は、ブラウザ拡張機能のスポークで **`f`** を押すと招待コードで参加できる（BMXt プロンプトで `sync -pair <コード>`、または **`w`** で所有者のみ読める招待ファイルを書き出す）。この方法では設定送信は行わない。自動起動は「変更しない／登録／解除」を選べる。拡張機能の `setting -restore-setup` で送信前の設定に戻せる。`bmxt setup --answers <file>` で回答ファイルの選択を事前適用（確認コードの承認は省略不可）。**互換性のない変更:** sealed envelope は v2 のみ（v1 は拒否）— CLI と拡張機能を両方更新すること。**§36:** セットアップページで引き換える前に、ブラウザの BMXt プロンプトで `password -set` または `password -unlock` を実行し、解錠しておく必要がある（未解錠ならページに案内が出る）。鍵の世代が違う場合は更新を案内する。 |
| **パスワード（§36）** | `~/.config/bmxt/config.json` の Family 鍵は暗号化した **`vault`**（Argon2id → AES-256-GCM）の中にだけ保存し、平文の `seedB64` は持たない。`bmxt`・`bmxt setup`・`bmxt daemon -start`・`sync -pair <bmxt-inv2.…>` は端末でパスワードを尋ねる（`/dev/tty`、エコーなし。引数・環境変数・door・MCP からは受け付けない）。ブラウザと同じパスワードを使う。招待（`bmxt-inv2.`）はこのパスワードで暗号化される。端末が無ければ案内付きで拒否。`bmxt exec` / `bmxt mcp` は尋ねず、解錠済みの常駐プロセスを使う。旧来の平文データは端末での確認後に破棄する（端末 ID・表示名・`settings.json`・履歴は残す）。詳細・更新手順・パスワードを忘れた場合: **[sync → パスワード保護](sync.md#sync-password)**。 |
| **Daemon（推奨常駐）** | `bmxt daemon -start` / `-close` のみ（`-` なしエイリアス可。daemon に **`-list` は無い**）。REPL なしの背景 **door + WebRTC hub**。pid は `~/.config/bmxt/daemon.pid`（config ディレクトリ）。Family とパスワードが必須（§36）: `-start` が端末でパスワードを尋ね、解錠済みの鍵をパイプで一度だけ daemon に渡す。**ログイン時の自動起動では解錠しない** — 自動起動した daemon はロックのまま案内を出して終了する。端末で `bmxt daemon -start` を実行すること。**OS:** Linux / macOS / Windows。**`-close`** は先に loopback **`POST /v1/daemon/shutdown`**（`bmxt daemon run` のみ有効。REPL 所有 door は **404**）。効かないときだけ強制終了。daemon pid 生存中は `bmxt` / `bmxt repl` は `:17653` を bind **せず**、**Interactive コントローラとして attach**（ピッカーは本地 · peer I/O は `POST /v1/hub/rpc`）。`bmxt exec` / `bmxt mcp` は `POST /v1/exec` のまま。attach 中の `quit` は daemon を止めない。 |
| **CLI ↔ daemon の役割** | **Daemon** = 接続ホスト（door + WebRTC）。**REPL（daemon あり）** = Interactive **コントローラ**（UI は本地 · peer は `/v1/hub/rpc`）。**REPL（daemon なし）** = 従来の同居ホスト（door bind）。**`exec` / `mcp`** = NonInteractive クライアント（`/v1/exec` のみ）。clap トップレベルはホストモード — 文法は REPL か `bmxt exec -- '…'`（裸の `bmxt tab …` は不可）。SoT: [`_context/cli-peer/CONTRACT.md`](../../../_context/cli-peer/CONTRACT.md) · [`hosts/cli/README.md`](../../../hosts/cli/README.md)。 |
| **System（プロセス管理）** | `bmxt system -list` / `-close <pid>`（clap host のみ）。**`-list`:** daemon 状態（pid ファイル + door）のあと、argv0 が `bmxt` / `bmxt.exe` のローカルプロセスを列挙（役割: `daemon` / `mcp` / `exec` / `repl` / `daemon-ctl` など。pid ファイル一致は `[daemon.pid]`）。**実行中の `system -list` / `-close` 自身は載せない**（空なら残留なし）。**`-close <pid>`:** 一覧上の BMXt プロセスのみ停止（任意 pid・自己は拒否）。daemon / pid ファイル対象は先に HTTP shutdown、その他は TERM→強制終了（Windows は強制経路）。 |
| **直接起動（従来の常駐）** | `bmxt` / `bmxt repl`（**Interactive** · `CommandIo` → プロセス FD）。Family 参加済みかつ **daemon pid が無い**とき **localhost 待ち受け** `http://127.0.0.1:17653/`（**127.0.0.1 のみ** bind · Family 認証付き `GET /v1/hello` · `POST /v1/handshake/offer` · `POST /v1/exec`。REPL 所有時の `POST /v1/daemon/shutdown` は **404**）。 |
| **ワンショット（exec）** | 常駐 **daemon または REPL** 待ち受け中に `bmxt exec -- 'sync -status'` 等。常駐側 **NonInteractive**（`POST /v1/exec`）で実行し **stdout/stderr** を印刷、Profile の exit で終了。`| picker` / 握手 ask / zenity は禁止。未常駐は明確なエラー + exit **1**（ハングしない）。 |
| **MCP（`bmxt mcp`）** | stdio MCP サーバ（ファサード）。MCP クライアントが `bmxt mcp` を起動し、各 `tools/call` が常駐 `/v1/exec` へ POST。`:17653` は bind **しない**。型付き tools + `bmxt_run` — **[BMXtCLI を MCP で使う](#bmxt-cli-mcp-ja)**。 |
| **door のセキュリティ** | 拡張機能用の経路（`/`、`GET /v1/hello`、`POST /v1/handshake/offer`）は Family の鍵で暗号化して保護する。CORS は `chrome-extension://` / `moz-extension://` のオリジンだけを許可し、`http(s)://` のページからは **403**。**セットアップ用の経路**（`GET /setup`、`/setup/app.js`、`/setup/app.css`、`POST /v1/setup/claim`、`POST /v1/setup/claim/{claimId}`）は `bmxt setup` の受付中だけ存在する（それ以外は **404**）。引き換え API は拡張機能の `Origin` が必須。CLI 専用の経路（`POST /v1/exec`、`/v1/hub/rpc`、`/v1/daemon/shutdown`）は、`~/.config/bmxt/door-token` の値を **`Authorization: Bearer <door-token>`** で送る必要がある（Unix は 0600。door の所有者が作成。有効期限なし。作り直すときは削除して再起動）。トークンが無いか違えば **401**、`Origin` があれば **403**。全経路で `Host: 127.0.0.1:17653` または `localhost:17653` が必須。`bmxt exec` / `bmxt mcp` / attach した REPL / `daemon -close` は自動でトークンを送る。**HTTP を直接呼ぶ場合は自分で付ける必要がある**。古い `bmxt` クライアントから新しい常駐側を呼ぶと、更新または再起動を案内する 401 になる。正本: [`_context/cli-peer/CONTRACT.md`](../../../_context/cli-peer/CONTRACT.md)（**Door security**）。 |
| **自動接続** | 各ブラウザで BMXt プロンプトを開くと、Family 認証付きで CLI 待ち受けへバックグラウンド再接続（todo §11）。Family 参加情報による認証に失敗した無関係な localhost サービスは無視。コピペ／ファイルはフォールバックとして存続。 |
| **プロンプト** | Family 準備済み → **`BMXt>`**（コマンド受付）。未参加 → **`BMXt*>`**。 |
| **接続ログ** | 通常のスクロール行（`connection` / `datachannel` / `connected: …`）。`BMXt>` 待ち中の非同期ログは **キュー経由でプロンプト上に排出し描き直し**（crossterm メイン画面。rustyline 不使用）。ICE `checking` は抑制。 |
| **ピア切断と終了** | REPL 継続中に最後のピアが切れたときのみ「ピア切断・待ち受け継続」案内（`LANG=ja*` なら日本語）。**`quit` / `exit` / EOF** で **`bmxt` プロセス自体が終了**（「待ち受け継続」は出さない）。 |
| **接続（フォールバック）** | `bmxt sync-connect [--offer]`、または REPL の `sync -offer` / `sync -accept`（Enter / `:pick`）。 |
| **握手ファイル** | `~/.config/bmxt/` の offer/answer JSON。OSC-8 `file://` 対応時あり。`@path.json` 推奨。 |
| **UI 設定 / i18n** | `~/.config/bmxt/bmxt-cli-ui-settings/settings.json`（export v2 同形）。locale: committed → env → `en`。REPL: `setting -list` / `-set`（即保存）；`-save` / `-cancel` は閉じる互換エイリアス（todo §12）。設定の `\| picker` は CLI 非対応。`setting -set log-level` は保存と一覧表示だけで、ブラウザのプロンプトの `[sync]` ログを絞り込む設定。`setting -log-export` はブラウザ専用で、REPL は拡張機能での実行を案内する。 |
| **コマンド文法** | 拡張と同じ（**`bmxt-core`** · CLI は WASM なし）。例: `tab -list --peers \| picker` · `bookmark -list --device <id>` · `history -list --device \| picker` · `tab -send <deviceId> …` · `bookmark -send <deviceId> --open\|--save\|--both …` · `sync -ping` · `aboutbmxt` / `aboutbmxt -system`。 |
| **行編集 / Tab** | メイン画面の行編集（**crossterm** · rustyline 不使用）。履歴（`↑↓` · `~/.config/bmxt/history`）。**Ctrl+R** 逆方向インクリメンタル履歴検索（拡張と同じ: 入力で絞込 · Ctrl+R/↓ で古い一致 · ↑ で新しい一致 · Enter でプロンプトへ挿入のみ · Esc で取消）。**`setting -set prompt-fire on\|off`**（即保存・Tab 補完可）でキャレットからの黄色い文字粒子を切替（**`BMXt>` 行と直下オーバーレイのみ**。プロンプトより上の端末ログはそのまま）。候補メニュー閉時の **灰色ヒント**は表示のみ（**Right は確定しない** · キャレット移動のみ＝拡張同期）。**Tab** で候補オーバーレイ（空行→第一全件）。**CLI のみ:** 行末で非空の部分トークンを打つと一致時に自動オープン（例: `nav en` → `-enter` · 空 typed は Tab のみ）。**↑↓** / **Tab** 移動 · **Enter** で同じベース `BMXt>` 行を書き換え＋次ティア再表示可（**実行しない**）· **Esc** / 先頭で **↑** で Tab まで抑制 · **部分一致**（1文字から・先頭一致を上位） · 置換対象は反転。メニュー閉時の **Enter** で行を実行。list プロデューサーの `-list` 後は **`\| picker`** 等を候補化。既に **`\|`** を打った右辺では `picker` / `close` など consumer 名を補完。 |
| **ローカル在庫なし** | CLI に Chrome/Firefox API は無い。裸の `bookmark -list` / `history -list` は接続 peer へ **`search_query`** で fan-out（flat）。`bookmark -add` / `-folder` / `-remove` / `-move` は peer **`bookmarks_ops`**。`history -delete*` は CLI **非対応**（ピア履歴削除は対象外）。backup/restore は拡張のみ。 |
| **CLI bridge 保存先** | 同じ PC のブラウザが `setting -storage bridge` または `setting -snapshot-storage bridge` を使うと、CLI が設定と snapshot の写しを `~/.config/bmxt/bridge/<chrome\|brave\|firefox>/bmxt-ui-settings/` に保管する（feature **`file_transfer`**）。約 50 MB までのファイルを分割して運び、サイズと SHA-256 が一致したときだけ書き込む。中断 · 取り消しされた転送は破棄する。CLI は snapshot が届くたびに `snapshots/index.json` を更新し、知らない版の snapshot は上書きしない。正本はブラウザ内部のまま。 |
| **snapshot 検索と `--open-file`** | `search -list --snapshot` の inbound **`search_query`** は、各 `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/` 直下の Markdown を検索する。`snapshots/cache/` は検索しない。拡張の **`snapshot --open-file`** は、CLI が **`snapshot_file_open`** を告知しているときこの CLI へ送る。**`snapshot_file_open`** は jail 済みの bridge ファイル（他ブラウザのサブディレクトリを含む）または配置済みの open-cache 写しを開く。**`file_transfer`** のアップロードはその写しを `~/.config/bmxt/open-cache/<browser>/snapshots/` へ書く。CLI の REPL は既存の bridge ファイルを OS の既定アプリで開き、NonInteractive の `bmxt exec` は Markdown を表示する。CLI が無い・古いときは拡張のプロンプトがその旨を出す。仕様: **[BMXT-WIRE/2](../spec/bmxt-wire.md)**。CLI の検索結果にも各ヒットの所在を表示する。 |
| **ブラウザでの snapshot コマンド** | `snapshot -save` · `-watch` · `-unwatch` · `-watch-list` · `-scan` · `-read` と、`-rule-pick` 以外の `-rule-*` は接続中のブラウザで実行する。**`--device <id>`** で対象を指定し、接続中のブラウザが 1 台だけなら省ける。読み取りは **`snapshot_query`**、変更は **`snapshot_ops`** を使い、変更はそのブラウザでの承認を待つ（一括許可の対象なら待たない。`-rule-delete` は常に一件ずつ承認する）。`-read` と `-rule-preview` は先頭 2 MB までを表示する。CLI から始めた保存は裏で bridge へ転送する。 |
| **取得元ピア（`--device`）** | **`--device <id>`** はその1台のみ一覧（ワンショット stdout）。ID なしの裸 **`--device`** はプランとして有効: 単独実行 → exit **2**；Interactive の **`… --device \| picker`** → 接続 peer を番号選択（1台なら自動）→ 既存の URL/タブ picker。**`tab`** / **`bookmark`** / **`history`** / **`search -list`** で同じ。 |
| **送信先ピア（open / send）** | flat URL picker（`bookmark` / `history` / peer `search`）: **Space** で URL マーク → **Enter** → 送信先ピア一覧 → **Tab** で1台以上マーク → **Enter** で開く（未マーク時はハイライト peer）。**取得元と送信先は独立**（ブラウザ A から一覧し B へ開く／送る）。typed CUI は従来どおり **`tab -send <deviceId>`** / **`bookmark -send <deviceId> [--open\|--save\|--both]`**（パイプ可）。CLI の **`--close`** はローカルタブがないため無視。 |
| **タブ picker / `--focus`** | `tab -list --peers \| picker` で **`hosts/cli/src/picker/`** 配下の ratatui picker。picker は typed 行（`tab -activate <tabId> --device <peerId> [--focus]`）を**組み立て**、**`run_line` / `DispatchBundle`** 経由で実行（Enter から直接 `tabs_ops` しない）。picker 開始時の **y/N** で **`--focus`**（peer ブラウザ前面化）を付けられる。oneshot `tab -activate … --focus` も同様。**Enter** で所有 peer へ activate（tab id はブラウザごと）。**q** / **Esc** まで開いたまま。開中は Family **`tabs_changed`**（拡張と同じ `first: "tab"`）で一覧を再取得し、可能なら選択位置を維持。 |
| **`aboutbmxt` / `dom` / `nav`（CLI）** | 共有文法: **`aboutbmxt`** / **`aboutbmxt -system`**；離散 **`nav -click\|-move\|-type --tab … --path … [--device …]`** と **`nav -scroll --tab … --up\|--down […] --device <id>`**（NonInteractive / MCP。scroll は承認待ちなしで、CLI では `--device` が必須）；ワンショット **`dom -list --device <id> --tab <n> […]`** → **`HostEffect::DomList`** / peer **`dom_list`**；任意の **`--scroll-scan`** / **`--scroll-step-vh`** / **`--scroll-max`** / **`--scroll-stable`** で遅延ロード観察。遠隔一覧は既定で DOM パスを付ける。Interactive **CLI 専用** の **`dom -wizard`**（型付き `dom -list` を組み立て）/ **`nav -enter`** は peer **HUD** を **`nav_control`** で駆動（矢印=24px 移動 · Alt+矢印=72px · Enter=`click` · **端末フォーカス維持** · Shift+矢印は非使用）。**`nav -exit`** で解除。`bmxt` バイナリ差し替え後は **`bmxt daemon`**（または従来常駐）を再起動し、door の parse に新フラグを載せる。 |
| **メッシュ** | 最初の peer は待ち受けまたは手動握手。以降は in-band メッシュ（CLI は紹介役。タブ操作のハブ中継はしない）。 |
| **ビルド** | `cargo build -p bmxt-cli` → `target/debug/bmxt`（release: `cargo build --release -p bmxt-cli`）。パッケージ version は **[`hosts/cli/Cargo.toml`](../../../hosts/cli/Cargo.toml)** の `version = "…"` のみ。ワークスペースルート [`Cargo.toml`](../../../Cargo.toml) にパッケージ version は **無い**。 |
| **プレビルド** | GitHub Releases の **`cli-v*`** — **[BMXtCLI GitHub Releases](#bmxt-cli-releases-ja)**（バイナリ + `SHA256SUMS.txt` + [`hosts/cli/release-notes.json`](../../../hosts/cli/release-notes.json) 由来の Release 本文）。 |

**コールドスタート（同一 PC）:** **初回は `bmxt setup` を推奨**（以下の手順をまとめて行う）。手動の場合: (1) CLI と各ブラウザで同じ Family に参加 · (2) 推奨は **`bmxt daemon -start`**（従来は `bmxt`）· (3) 各 BMXt プロンプト窓を開く → Family 認証付き自動再接続 · (4) `bmxt` / `bmxt repl` を開く → daemon にコントローラとして attach し peers を即利用可。確認は **`bmxt system -list`**。daemon 停止は **`bmxt daemon -close`**（一覧上の個別プロセスは **`bmxt system -close <pid>`**、例: 残った `mcp`）。従来 REPL は **`quit`** / **`exit`**（attach 中 REPL の `quit` は daemon を**止めない**）。

<a id="bmxt-cli-llm-ja"></a>

#### BMXtCLI を LLM で使う

モデルは **常駐 1 本 + ワンショット多数** — 稼働中コンテナへの **`docker exec`** と同型（毎回 `docker run` しない）。

| 役割 | コマンド | `:17653` を bind するか |
|------|----------|-------------------------|
| **常駐（サーバ）** | **`bmxt daemon -start`**（推奨 · todo §21）または従来の `bmxt` / `bmxt repl` | する（Family 参加済み時） |
| **LLM / スクリプト（クライアント）** | `bmxt exec -- '<文法行>'` | **しない** — `POST /v1/exec` のみ |
| **MCP クライアントプロセス** | `bmxt mcp`（stdio JSON-RPC。Cursor / Claude Desktop 向け推奨） | **しない** — tools 経由で同じ door |

**準備（人またはブートストラップ。LLM の毎ターンではない）:**

1. CLI とブラウザで同じ Family に参加し、BMXt プロンプト窓を開いて peer がつながる状態にする。
2. 常駐を **1 本**起動: 推奨は `bmxt daemon -start`（`bmxt system -list` で確認）。従来は `bmxt` / `bmxt repl`。localhost 待ち受け（`http://127.0.0.1:17653/`）を確認。
3. エージェントに `bmxt` バイナリのパスを渡す（例: `target/release/bmxt`）。終了時は `bmxt daemon -close`（個別停止は `bmxt system -close <pid>`）。

**LLM / ツールの各ターン** — サブコマンド **`bmxt exec`** を普通のワンショットシェルコマンドとして実行する（別の `bmxt` / `bmxt repl` を起動しない）:

```bash
# 文法行は必ず引用符で囲む（シェルが `|` をパイプと解釈しないように）。
./path/to/bmxt exec -- 'sync -status'
./path/to/bmxt exec -- 'tab -list --peers'
./path/to/bmxt exec -- 'bookmark -list --device <id>'
./path/to/bmxt exec -- 'history -list --device <id>'
./path/to/bmxt exec -- 'tab -send <deviceId> https://example.com --group MyGroup'
./path/to/bmxt exec -- 'bookmark -send <deviceId> --save https://example.com'
./path/to/bmxt exec -- 'dom -list --device <id> --tab <n> --html --scroll-scan'
./path/to/bmxt exec -- 'nav -click --device <id> --tab <n> --path 0.1.2'
./path/to/bmxt exec -- 'help'
echo $?   # Profile exit: 0 成功 · 1 失敗 · 2 misuse · 127 不明コマンド
```

| チャネル | エージェント向けの意味 |
|----------|------------------------|
| **stdout** | コマンド結果行のみ |
| **stderr** | 診断（usage・エラー・「常駐なし」） |
| **exit** | プロセス終了コード — 拡張と同じ BMXt POSIX Profile |

**シェル組み込み `exec` ではない:** Gemini CLI などの `run_shell_command` は、「exec = 対話 TTY へのアタッチ／シェル置換」と誤解して拒否することがある。**`bmxt exec` は無関係** — **新しい短命プロセス**が `POST http://127.0.0.1:17653/v1/exec` し、stdout/stderr を出して終了する CLI サブコマンド。常駐 REPL の stdin に張り付く必要はない。必ずフル argv（`bmxt exec -- '…'`）を書き、裸のシェル `exec` は使わない。

**やってはいけないこと（よくある失敗）:**

- エージェントから **2 本目**の `bmxt` / `bmxt repl` を起動する — door が `Address already in use`（ポート **17653**）になり、バナーは「準備済み」に見えることがある。
- `bmxt exec` 内で `| picker`・握手 ask・zenity を期待する — NonInteractive では拒否（配送・接続は REPL で事前設定）。
- 1 回の `bmxt exec` でコールドスタートから peer まで自己完結させる — 対象外。常駐を上げたままにする。
- 引用なしの `|` をシェルに渡す（`… | picker`）— bash が外部 `picker` を探しに行く。文法行全体を引用する。

**エージェント向けツール定義のヒント（コピー用）:** 「常駐 `bmxt` は 127.0.0.1:17653 で待ち受け済み。ブラウザ／Family 操作のたびに、通常のシェルツールで `./path/to/bmxt exec -- '<文法行>'` をちょうど1回実行せよ。これは BMXt ワンショットクライアント（HTTP POST）であり、**シェル組み込みの `exec` ではない**。常駐プロセスの stdin にアタッチする必要もない。`bmxt` / `bmxt repl` は起動するな。裸の `exec` は使うな。」利用可能なら MCP を優先 — **[BMXtCLI を MCP で使う](#bmxt-cli-mcp-ja)**。

**この host の対象外:** **端末内**への `nav` / `dom` ページオーバーレイ描画（peer overlay の遠隔操作は todo §17 の範囲）、設定の `| picker` / FSA、ピア履歴削除、CLI の `bookmark|history -backup/-restore`、ネイティブメッセージング、既定経路での公開 STUN/TURN、ローカル CA / HTTPS CLI、exec IPC の真のインクリメンタル配信、CLI 上のフォルダ／日付ツリー TUI（flat `search_query` のみ · todo §16.7 まで）、複数 daemon / 複数 door（当面 door は `:17653` ひとつ · todo §21）。契約: [`_context/cli-peer/CONTRACT.md`](../../../_context/cli-peer/CONTRACT.md) · チェックリスト: `_context/todo.md` §11–§21。

<a id="bmxt-cli-mcp-ja"></a>

#### BMXtCLI を MCP で使う

**Model Context Protocol** 対応は CLI host のみの **stdio ファサード**（`bmxt mcp` → 常駐 `POST /v1/exec`）。拡張のストア更新は不要で、新しい `bmxt` バイナリを出せばよい。正本: [`_context/cli-peer/CONTRACT.md`](../../../_context/cli-peer/CONTRACT.md)（MCP 節）· 実装: [`hosts/cli/src/mcp/`](../../../hosts/cli/src/mcp/)。

**準備:** LLM / `exec` と同じ常駐 — 推奨は **`bmxt daemon -start`**（Family 参加済み · door `127.0.0.1:17653`）。クライアントに MCP サーバを登録（`bmxt` の絶対パス推奨）:

```json
{
  "mcpServers": {
    "bmxt": {
      "command": "/path/to/bmxt",
      "args": ["mcp"]
    }
  }
}
```

**Cursor:** 上記 JSON を **`~/.cursor/mcp.json`**（ユーザ全体）または **`<project>/.cursor/mcp.json`**（このリポジトリのみ）に置く。**Settings → MCP** で **bmxt** を有効化。Cursor は `bmxt mcp` を stdio 子プロセスとして起動する。daemon（または従来 REPL）は別途常駐させておく。バイナリ差し替え後は MCP をオフ→オン（または Cursor 再起動）してプロセスを載せ替える。

| ツール | 種別 | 文法（組み立て） |
|--------|------|------------------|
| `bmxt_run` | 退避口 | 生 `{ "line": "…" }` |
| `bmxt_help` | 読み取り | `help` |
| `sync_status` / `sync_members` / `setting_list` | 読み取り | `sync -status` · `sync -members` · `setting -list` |
| `tab_list` / `bookmark_list` / `history_list` / `search_list` / `dom_list` | 読み取り | list + 任意 `--peers` / `--device` / query / CLI `dom` フラグ（`dom_list` は **`scroll_scan`** → `--scroll-scan`。遠隔の行は既定でパス付き） |
| `tab_shot` | 読み取り（画像） | `tab -shot --device --tab` → DOM 模式図 JPEG を MCP **image** ContentBlock（+ meta / `tab-shot-target:` path） |
| `tab_activate` / `tab_send` / `open_url` / `bookmark_send` | 変更（承認まで保留 · `reason`） | activate / send / 裸 URL / bookmark send |

**セキュリティ（既定では変更はすべて人が一件ずつ承認）:** `bmxt mcp` は全ツールを一覧に出す。読み取りツールは読み取り専用で送る。状態を変える行（URL を開く・close・`nav -click|-type`・`tab -send`・効果へのパイプ など）は対象ブラウザへ届き、そのブラウザの門番 **BMXt-gate**（[sync](sync.md#sync-security)）が **保留** し、そのブラウザの承認 picker に並べる。そのブラウザで人が承認中（`password -session`、プロンプト `!!!>`）にキーボードで承認するまで何も実行されない。承認は picker の専用プロンプトで `approve` と打ち、要求に表示された確認用の符号を入力して行う。承認は既定では一件ずつだが、符号のあとで人が **そのプロンプト窓を閉じるまで** この CLI からの変更を確認なしで許可することもできる。この許可は同じ CLI を通るすべての経路（`bmxt mcp` · `bmxt exec` · `curl` · hub RPC）に効き、窓に赤い枠が出る。窓を閉じる · 再読み込みする · CLI が切断する · 鍵をロックする · 取り消す、のいずれかで終わる。閉じる · 削除する操作は常に一件ずつ承認する。エージェントからこの許可を求めてはならない。判定はそのブラウザの監査記録（`sync -audit`）に残る。短い **`reason`** を付けること（picker に表示される）。拒否・時間切れは案内文を返す（exit 1）。回避して再試行しないこと。CLI 自身を変える行（`setting -set`・`sync -setname` など）は door から拒否される。人が REPL で実行する。他ブラウザのページ読み取り（`dom_list`・`tab_shot`）には、読まれる側のブラウザで `sync -allow <device> --dom|--capture` が必要。`--allow-mutations` は廃止（指定しても案内を出して無視）。拡張と CLI は同時に更新すること。古い常駐・peer は更新案内付きで拒否される。ページ由来の stdout は `<<<BMXT_UNTRUSTED_PAGE_DATA nonce=…>>> … <<<END_BMXT_UNTRUSTED_PAGE_DATA nonce=…>>>`（呼び出しごとに新しい乱数 nonce）で囲み、Web の内容と指示を区別できるようにする。

**エージェント向け視覚 + `dom` / `nav`:** **`tab_shot`** は操作要素の **DOM 模式図**と **`tab-shot-target:`**（**path** 付き）を返す。その path で **`bmxt_run`** の **`nav -click|-move|-type --tab … --path …`** を実行する。より広い inventory（パス付き）や **`scroll_scan`** が必要なときだけ **`dom_list`** を使う。内側のスクロール領域は **`bmxt_run`** の `nav -scroll --tab <id> --up|--down [--selector …] --device <id>`（承認待ちなし）。必要なら再 **`tab_shot`**。MCP から Interactive の **`nav -enter`** HUD は駆動しない。`bmxt` 更新後は **daemon** 再起動と MCP オフ→オンで door parse とツールスキーマを両方更新する。

**エージェント向け snapshot:** 拡張と同じ snapshot コマンドに `--device <id>` を付けて **`bmxt_run`** で実行する。`snapshot -watch <tabId> --device <id>` で監視を始め、`snapshot -watch-list --device <id>` でファイル名を調べ、`snapshot -read --path <file> --device <id>` で本文を読む。取得範囲を変えるときは `snapshot -rule-candidates` · `snapshot -rule-preview` · `snapshot -rule-set` を使い、`--rule <ruleId>` を付けて監視を始め直す。遅延読み込みや仮想化のあるページは、`-watch` のあと `snapshot -scan <tabId> --up|--down [--max <n>] --device <id>` を実行する（承認待ち）。`-read` と `-rule-preview` は先頭 2 MB までを返し、省略したときはその旨を示す。[`snapshot`](snapshot.md) を参照。

型付きツールの文字列引数は **単一トークン**（空白 / `|` 不可）。パイプ・複合・空白入り引数は **`bmxt_run`**。結果に `exitStatus` と stdout/stderr を含め、Profile の非ゼロ exit は MCP `isError`。エージェントから常駐の二重起動は禁止。`bmxt mcp` は daemon を管理しない（`bmxt daemon -start` / `-close` は人／運用側）。Cursor が起動した `mcp` と daemon を並べて見るには **`bmxt system -list`**（一覧コマンド自身は表示しない）。

<a id="bmxt-cli-releases-ja"></a>

#### BMXtCLI GitHub Releases（プレビルドバイナリ + チェックサム）

端末 peer **`bmxt`** を GitHub で配布・検証するための公開マニュアル（メンテ／利用者共通）。バイナリは **git にコミットしない**。[GitHub Releases](https://github.com/UNRsports/bmxt/releases) のアセットとしてだけ公開する。ワークフロー: [`.github/workflows/release-cli.yml`](../../../.github/workflows/release-cli.yml)。

**OS ごとネイティブ:** `bmxt` は Rust ネイティブバイナリ（ELF / PE）。Linux 向けビルドを Windows では実行できない。OS と CPU に合うアセットを選ぶこと。macOS 向けバイナリは公開しない（メンテナが Mac で動作確認できないため）。

##### リリースアセット

| アセット | 対象 |
|----------|------|
| `bmxt-linux-x86_64` | Linux x86_64（glibc） |
| `bmxt-windows-x86_64.exe` | Windows x86_64 |
| `SHA256SUMS.txt` | 上記バイナリの SHA-256 ダイジェスト一覧 |

ダウンロード URL 例（バージョンを差し替え）:

`https://github.com/UNRsports/bmxt/releases/download/cli-v0.1.0/bmxt-linux-x86_64`

名前付きアセット向けの「常に最新」固定 URL はない。Releases ページかバージョン付き URL を使う。現時点のスコープ外: Linux aarch64、macOS、コード署名。

##### ダウンロードと配置（利用者）

1. [Releases](https://github.com/UNRsports/bmxt/releases) で最新の **`cli-v*`** を開く。
2. 合うバイナリと **`SHA256SUMS.txt` を同じ Release から** 両方ダウンロードする。
3. 次節でチェックサムを照合したうえで、実行権限を付け必要なら `PATH` へ置く:

```bash
# Linux（例）
chmod +x bmxt-linux-x86_64
mv bmxt-linux-x86_64 ~/.local/bin/bmxt   # または PATH 上の任意の場所
bmxt --help
```

Windows では `bmxt-windows-x86_64.exe` を `bmxt.exe` にリネームしてもよい。`PATH` 上に置く。

**未署名:** Authenticode 署名はしていない。初回実行で Windows SmartScreen が警告することがある。本リポジトリの Releases から取得し、チェックサムが一致する場合にのみ許可すること。

##### チェックサム（概念と理由）

**チェックサム**はファイルのバイト列から計算した指紋（ここでは **SHA-256**）。同一ファイルなら毎回同じ値、1 バイトでも変われば別の値になる。

`SHA256SUMS.txt` により、ダウンロードしたファイルが **その Release に CI が添付したアセットとバイト一致**かを確認できる（破損や差し替えの検出）。作者の善意そのものは証明しない — **同じタグの公式 Releases からバイナリと SUMS の両方を取る**ことが前提。

**検証（Linux）:**

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
# または 1 ファイルだけ:
sha256sum bmxt-linux-x86_64
# 表示されたダイジェストを SHA256SUMS.txt の該当行と照合
```

**検証（Windows · PowerShell）:**

```powershell
Get-FileHash .\bmxt-windows-x86_64.exe -Algorithm SHA256
# Hash を SHA256SUMS.txt の該当行と比較
```

##### メンテ用公開手順

タグ接頭辞は **`cli-v*`**（拡張のストア用タグと分離）。`cli-v` の直後の semver は [`hosts/cli/Cargo.toml`](../../../hosts/cli/Cargo.toml) の **`version`** と一致させる（CI が検査する）。ワークスペースルート [`Cargo.toml`](../../../Cargo.toml) にパッケージ version は **無い**（members / profile のみ）。

1. **`hosts/cli/Cargo.toml` だけ**の `version` を上げる（例: `0.2.0` → `0.3.0`）。
2. [`hosts/cli/release-notes.json`](../../../hosts/cli/release-notes.json) に同じ semver キーを追加（必須の非空 **`extension`**＝対応する BMXt 拡張の `package.json` 版、および空でない `ja` / `en` 箇条書き配列）。タグ push 時 **Release BMXtCLI** がキーを読み、対応版の節と EN+JA を `release-body.md` に書き、`softprops/action-gh-release` の **`body_path`** で GitHub Release 本文へ載せる（UI への手転記は不要）。キー欠落・`extension` 空・箇条書き空・不正 JSON は **job 失敗**。
3. 同じ CLI ノート（と対応表の行）を **[`docs/ja/changelog.md`](../changelog.md)** / **[`docs/changelog.md`](../../changelog.md)** の先頭へ追記する。
4. 出荷するブランチ（通常 `main`）にコミットする（`release-notes.json` 注入用 workflow / README 変更が未マージならそれも含める）。
5. annotated タグを切って push する:

```bash
git tag -a cli-v0.3.0 -m "BMXtCLI 0.3.0"
git push origin cli-v0.3.0
```

6. GitHub Actions の **Release BMXtCLI** が `ubuntu-latest` / `windows-latest` でビルドし、そのタグの Release に 2 バイナリ + `SHA256SUMS.txt` + `release-notes.json` 由来の EN+JA 本文を載せる。
7. Release ページでアセット名・`SHA256SUMS.txt`・日英リリースノート・少なくとも 1 OS で `bmxt --help` / スモークを確認する。

`target/release/bmxt`（や OS 別コピー）をリポジトリへコミットしない。このワークフローにストア認証（`SUBMIT_KEYS`）や署名鍵を載せない。ノートは **バイナリに埋め込まない**（GitHub Release 本文のみ）。

手動再実行: Actions → **Release BMXtCLI** → **Run workflow**（YAML の `workflow_dispatch` 設定に従う）。

