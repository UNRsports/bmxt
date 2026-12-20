# 変更履歴

> English: **[docs/changelog.md](../changelog.md)**.
>
> 俯瞰（バージョン / 時代 / 機能テーマ）と平易な解説: **[changeReport](change-report.md)**。
>
> **拡張**（`package.json`）と **CLI**（`hosts/cli/Cargo.toml` · タグ `cli-v*`）の製品セマンバーは **独立**です。実行時の互換は製品版の一致ではなく `wireProtocol` + `features`（`sync -status` 参照）です。

## 正本

| 面 | パス | 役割 |
|----|------|------|
| 拡張（現行バナー） | [`shared/lib/features/release-notes/release-notes.json`](../../shared/lib/features/release-notes/release-notes.json) | **出荷中**拡張版向けのウィンドウ内アップグレード案内のみ |
| 拡張（ウェルカム履歴） | [`site/welcome-content.json`](../../site/welcome-content.json) | ホスト済みウェルカムページの履歴 |
| CLI（GitHub Release 本文） | [`hosts/cli/release-notes.json`](../../hosts/cli/release-notes.json) | 現行 CLI タグのノート + 必須 `extension` 対応欄 |
| 本ページ | `docs/ja/changelog.md` | **累積**の人間向け履歴（JA） |

リリース時は JSON 正本を更新し、**あわせて本ページ先頭へ追記**してください。

## 対応リリース（CLI ↔ 拡張）

| CLI | 拡張 | 備考 |
|-----|------|------|
| **0.4.1** | **0.96.7** | BMXT-WIRE/1（厳格なフレーム検証・送信元照合）、`tab -pin-on` / `-pin-off`、デスクトップ専用化。`wireProtocol` は 1 のまま |
| 0.4.0 | 0.96.6 | `bmxt setup` ウィザード。Family の envelope は v2 のみ — 両方を一緒に更新 |
| 0.3.6 | 0.96.4 | localhost の door のセキュリティ修正。拡張機能の更新は不要 |
| 0.3.5 | 0.96.4 | `hosts/cli/release-notes.json` の `extension` に記録 |
| 0.3.4 以前 | *（CLI ノート未記録）* | 対応欄は CLI 0.3.5 から |

## 拡張機能

### 未リリース（§35 — ピアからの変更はすべて人が承認）

- **破壊的変更（CLI と同時に更新）:** Family のピアや CLI からの状態変更（タブを開く・閉じる・アクティブ化・移動、`nav -click|-type`、ブックマーク変更など）は、このブラウザで **保留** され、プロンプト下の承認パネルに表示される。**承認** を押すまで実行されない（プロンプトでの Enter では承認されず、ボタンは短い遅延の後に有効化）。拒否または 60 秒の時間切れは送信元へ理由を返す
- ブラウザのピアには期限付き許可（15 分 / 1 時間 / ブラウザを閉じるまで）も選べ、有効な許可はバーに表示され取り消せる。CLI ピアは一件ずつの承認のみ。承認がピア間で転送されることはない
- 他端末からのこのブラウザの読み取り（`dom -list`・`tab -shot`）は **既定で拒否**。新コマンド `sync -allow <deviceId> --dom|--capture|--all` と `sync -deny <deviceId> [--dom|--capture|--all]`。`sync -members` に許可状態を表示
- 送信側は拒否・時間切れ・未許可の理由を平易な案内文で表示
- セキュリティ判定は独立した Rust crate（`bmxt-security`、WASM 経由）。ワイヤ feature `security_grants`・`hold_notice`・任意の `reason`

### 0.96.7

- スマホ版ブラウザのサポートを廃止: 設定 `host-ui` とモバイル UI（補助キーバー・候補のタップ確定）を削除。設定に残る `hostUiMode` / `extraKeysMode` は読み込み時に無視する。Firefox の manifest から `gecko_android` を外した
- 候補メニュー: 1 文字目から部分一致で絞り込み（前方一致を上位に表示。bmxt-core で CLI と共通）
- `tab -pin-on` / `tab -pin-off` を追加（`[<tabId>…] [--device <id>]`。ID 省略時は操作先タブ。`tab -list | tab -pin-on` のようにパイプの受け手としても使える）。タブピッカーの操作メニューにもピン留め／解除を追加
- グループ名・表示名・URL などの引数でクォート（`'…'` / `"…"`）とエスケープを解釈。タブグループ名に余計な記号が付く不具合を修正
- Family DataChannel の規範仕様 **[BMXT-WIRE/1](spec/bmxt-wire.md)** を制定（`shared/manifest/bmxt-sync-wire.json` から TS / Rust を生成）: 厳格なフレーム検証、DataChannel の相手と `from` が一致しないフレームの破棄、冪等キー、切断時の規範、`peer_announce` の実行時 `capabilities`
- リモート nav: `nav -enter --device <id> --tab <tabId>` で Family ピアのタブを nav 操作できるように。入力（Chrome では `translate -on` の翻訳も）は手元のプロンプトに留まり、確定したテキストだけを送る。候補メニューはリモート nav を受け付けるピア、続けてそのピアの https タブを案内する
- `sync -remote-nav [--on|--off]` を追加し、ピアからのリモート nav を許可／拒否できるように（既定 on）
- 内蔵 Translator が無いブラウザ（Firefox）では、`translate -on` は有効化せずに案内を表示する

### 0.96.6

- **互換性のない変更:** Family の envelope は v2 のみ（CLI 0.4.0 と対で更新）
- `bmxt setup` 用の静的 content script を `http://127.0.0.1:17653/setup*` / `http://localhost:17653/setup*` に追加（引き換え · Family 参加 · プロンプト窓はページのボタン押下でのみ開く）
- セットアップ中に限り CLI からの設定送信を 1 回だけ受け入れる（上書き前の設定は `bmxt_ui_settings_pre_setup_backup_v1` に保存）。`setting -restore-setup` で復元できる
- 外部（FSA）保存を使っている場合、セットアップ中に外部へ書けなければ保存先を内部へ切り替え、送られた設定を反映する
- 互換 feature `envelope_v2`、`setup_session`、`settings_apply`
- プロンプトに `setup` コマンドを追加: Tab で `setup` / `--answers` / `help` を補完。`setup help` でセットアップウィザードのマニュアルを表示（`help` にも掲載）。`setup` 自体は端末でウィザードを実行するよう案内する
- Firefox: ツールバー／ショートカットからのホスト権限要求で、ローカル door のオリジン（`http://127.0.0.1:17653/*` · `http://localhost:17653/*`）も同時に要求するように（無いと `/setup` の content script が動かない）
- 修正: ブラウザ再起動後に保存済みの窓 ID が再利用された場合、BMXt 窓を開く操作で無関係な窓が前面化されていた問題

### 0.96.4

- `tab -shot` を追加。操作可能な要素を模式図（JPEG）と path 一覧で取得し、MCP / LLM の視覚的なブラウザ操作を支援
- Family で接続した別ピアのタブからも同様に取得可能

### 0.96.3

- ローカルWebRTCハブへの自動再接続と、ローカルsyncのON/OFF切り替えを実装（切り替えは即座に反映）
- コマンドを正本とする正規化を徹底（nav / dom / close ほか）。pickerの組み立ても追従
- ページ閉じ（close）のマルチピア対応を実装
- domコマンドに遅延スキャンおよび無限スクロール対応を追加
- WebRTC上の別ピア操作を、拡張機能側からも実行可能に
- 拡張機能とCLIのバージョン整合確認を実装
- ブラウザ間メッシュ接続の復帰不能を修正し、復帰処理を堅牢化
- 接続先を帯UIとしてプロンプト上部に固定し、接続中ハブの種類を明記

### 0.96.1

- searchコマンドの処理を改善
- 不要になったコードを削除
- テキスト入力時にエフェクトが表示できる設定を追加
- settingコマンドの実装を改善
- システムチェック機能を実装
- bookmarkおよびhistoryコマンドにpickerを実装
- pickerの汎用化と動作範囲の見直し
- その他、全体の細部修正

### 0.9.5

- UIの細部動作と内部のコマンドや連携処理の仕様を見直し

### 0.9.4

- 処理結果にアイコンを表示するように修正
- UIの細部動作見直し
- 内部のコマンド処理仕様を見直し

### 0.9.1

- searchコマンドの検索結果表示動作を修正・調整
- sync機能によるプロファイル間タブ移動にてグループを維持する仕様を調整
- プロンプト開始時に公式サイトとサポートLLMへのリンクを表示する仕様を追加

### 0.9.0

- tabコマンドでのピッカー内で絞り込み検索機能動作を修正
- webRTCによる別プロセス間の連携機能を実装

### 0.8.7

- 候補メニューへコマンドの説明表示を実装
- 操作方法を学ぶためのチュートリアルを実装

### 0.8.5

- host_permissions権限によりページリロード不要での動作を実装
- ページ内操作（nav / dom / search --page / snapshot）を https のみに限定
- RUN_CMD / NAV_CONTROL の送信元を拡張 UI に限定
- テスト手法見直しによる動作の確実性担保

### 0.8.4

- searchコマンドでのピッカー動作を改善

### 0.8.3

- プロンプトにて日本語テキストに対するキャレット処理に不具合があり表示が消える現象を修正

### 0.8.2

- android版vivaldiにてchrome拡張機能が使用可能になったため、スマートフォンでの利用も考慮したUIを実装

### 0.8.0

- タブ内でフロートプロンプトを使用できるよう改善し、ポップアップウィンドウとの使い分けを可能にした
- コマンド間および候補メニューの規格化実装と、それに合わせたリファクタリング
- pickerコマンドを「browse」に変更
- tabsなど各詳細バー表示UIをctrl+cで終了可能に実装
- typescript6へのアップと、コード細部の修正
- nav: カーソル下の識別ラベル（kind:key）表示、/ による属性インクリメンタルジャンプ、成功 activate の origin 学習
- tabコマンドや、backやreloadなどタブ操作コマンドを独立させ、browse機能に依らないコマンドによる直接操作を実装開始
- 内部: コマンド解釈コアを Rust/WASM に移し、UI は表示とブラウザ API 実行に専念
- tabs コマンドを tab に改名。履歴・リロード・タブ閉じを nav から tab へ移動（nav は -enter/-exit/-windowclose）

### 0.7.5

- tabsモードpicker動作の調整
- settingモードのデータ書き出し先を選択可能に実装
- snapshot機能を実装し、ユーザが任意でwebページをマークダウン形式かつ希望するディレクトリにも保存可能に実装
- domコマンドpickerを利用した既存機能を「--normal」モードとし、新規--withモードを追加し動作修正と改善を実装
- &&による複数コマンドが実行可能なように実装

### 0.6.9

- ウェルカムページを外部化してパッケージサイズを削減
- フレームワークをplasmoからwxtへ、パッケージ管理をnpmからpnpmへ移行
- tabsモードのピッカーにて操作方法を変更し、より直感的かつ操作と視線移動が減るように実装
- フレームワーク移行に伴う、全体のリファクタリング
- 動作低下の原因となっていたwasmによるsqliteの採用を廃止

### 0.6.0

- 拡張機能のウィンドウを通常のポップアップウィンドウに変更
- searchモードの刷新とジョブ制導入にあわせてsqliteによるキャッシュを実装

### 0.5.6

- 英語／日本語切り替え機能実装後も残っている併記部分の洗い出しと切り替え仕様の徹底
- tabsモードのUI調整
- 画面スペースの有効活用のためsplit機能を廃止し、sessionコマンドによるセッション切り替えUIを実装

### 0.5.3

- 拡張機能のショートカットを、起動用とリセット用に変更
- 設定機能を実装し、拡張機能の外観を調整／保存／読み込み可能に実装
- tabsモードにてファビコン表示を実装し、タブタイトル周辺の表示不具合を修正
- 各コマンドにおけるpicker操作を変更し、より直感的かつ操作と視線移動が減るように実装
- picker操作変更に伴う関係各種の操作体系も見直し
- searchモードの大幅刷新

### 0.4.6

- tabsモードにて新規タブグループの作成ができない現象を修正

### 0.4.5

- npm依存関係の整理
- findコマンドをsearchコマンド（モード）へ変更して機能強化し、検索結果を細分化して各要素へ直接ジャンプ可能に
- tabsモードのピッカーにて、ウィンドウやタブグループのツリーを開閉可能に実装
- tab -setting -page-active（--auto / --manual）でハイライト時の自動タブアクティブ化を切替可能に実装

### 0.4.1

- コード内修正
- navモードでの文字入力に関する不具合修正
- 翻訳モードからピッカーを廃し、シンプルな仕様に改善

### 0.4.0

- navモードの動作不具合修正
- 翻訳機能実装
- 候補メニュー動作の調整
- ウェルカムページのオープン動作修正

### 0.3.8

- バージョンアップ時のウェルカムページ表示を実装
- tabsモードでの絞り込み時に一覧に操作フォーカスがいかないよう修正
- マウス操作を見直してプロンプト内のテキストを選択可能にするとともに、基本的にキーボードのみでの操作に重点を移動
- ブラウザ内の横断検索機能を改善
- 補完メニューの動作を改善

### 0.3.5

- rust採用を廃止し、ファイルサイズを縮小
- tabsモードに:editサブコマンドを追加してタブグループとウィンドウ名の編集を行えるようにした
- 日本語IME風の入力補助機能実装
- 各コマンドで表示されるピッカー（リスト表示）をサイドパネル方式に変更し、操作面も見直し
- domパネルで要素の選択と、それに同期したブラウザでの表示位置ジャンプを実装
- 新たにnavモードを実装し、ブラウザのタブ上に仮想カーソルを表示して操作できるようにした

## CLI（BMXtCLI）

GitHub Releases: タグ `cli-v*` · [releases](https://github.com/UNRsports/bmxt/releases)。

### 未リリース（§35）

- **破壊的変更（拡張と同時に更新）:** `bmxt mcp --allow-mutations` を廃止（指定しても案内を出して無視）。MCP ツールは常に全件公開。書き換え系ツールと `bmxt_run` は任意の `reason` を受け取り、変更は受信側ブラウザで人が承認するまで保留される
- door（`bmxt mcp`・`bmxt exec`）は CLI 自身を変える行（`setting -set`・`sync -setname` など）を拒否する。REPL で実行すること。policy の応答は `read_only` / `peer_only`。古い常駐は再起動案内付きで拒否
- ハブ RPC のメソッドは閉じた表で管理し、未知のメソッドは拒否
- バスは `security_grants` 未対応 peer への変更を拒否し、保留中の要求を最大 90 秒待ち、応答は要求先 peer からのみ受理し、拒否・時間切れ・未許可の案内を表示
- `sync -allow` / `sync -deny` はブラウザ専用。CLI では実行場所を案内する

### 0.4.1

対応拡張: **0.96.7**

- `tab -pin-on` / `tab -pin-off` を追加。接続中ブラウザのタブをピン留め／解除できる（`tab -pin-on <tabId>… --device <id>`、または `tab -list --device <id> | tab -pin-on` のようにパイプで指定）
- REPL の候補メニューを前方一致から部分一致に変更（1 文字から絞り込み、前方一致する候補を上位に表示）
- グループ名・表示名・URL などの引数でクォート（`'…'` / `"…"`）とエスケープを解釈するように。タブグループ名に余計な記号が付く不具合を修正
- スマホ版サポートの廃止に伴い、設定 `host-ui` を削除（以前の設定ファイルはそのまま読み込める）
- 接続した端末間の通信を **[BMXT-WIRE/1](spec/bmxt-wire.md)** に準拠させ、送信元が一致しないメッセージを破棄するように
- ファジングテストで見つかった、不正な有効期限を含む Family メッセージの受信時に異常終了する問題を修正

### 0.4.0

対応拡張: **0.96.6**

**互換性のない変更:** sealed envelope は **v2 のみ**（ヘッダーを AAD で認証 · `envelopeId` の再送拒否 · 有効期限の強制）。v1 の相手は更新案内付きで拒否する — CLI と拡張機能を一緒に更新すること。

- `bmxt setup` を追加: Family · 接続ホスト · ブラウザ拡張機能 · 設定送信 · 任意の自動起動 / Cursor MCP / 回答ファイル（`--answers`）を扱う Anaconda 風ハブ／スポーク型 TUI。初回利用時に推奨
- ブラウザは door 上の時限式静的ページ（`/setup`、URL フラグメントに 5 分・1 回限りの引き換え券）から参加し、端末で 6 桁の確認コードを承認する（ECDH P-256 + HKDF）
- WebRTC での設定送信（`settings_apply`）は 10 分間のセットアップセッション中に **ブラウザ側の UI 設定をすべて上書き**する。背景画像は任意。古い拡張機能は警告して送信をスキップ
- 既存 Family · 稼働中の daemon · 双方の設定変更 · 既存の自動起動 / MCP 設定を警告
- セットアップページが使えない場合の招待コードによるフォールバック（`f`。`w` で所有者のみ読める招待ファイル）。自動起動の解除にも対応
- ウィザードの最初に言語選択画面（日本語 / English）を追加。選択は CLI の UI 言語として保存し、ハブから変更可能。回答ファイルに任意の `locale` を追加
- REPL で `setup` と入力すると、REPL の接続のままウィザードを実行できるように。Tab 補完と `setup help` / `help` のマニュアルにも対応（bmxt-core 共通コマンド）
- ハブに「**ブラウザを追加**」を追加: 同じページと 6 桁コードでブラウザを 1 台ずつ参加させ、承認直後にそのブラウザへ設定を送るかを選べる。Family 参加済みならハブはこの項目から始まり、最終画面の `a` でも追加できる
- REPL: 単独の `setup` は、補完メニューに `help` / `--answers` が出ていても Enter でウィザードを起動する
- 修正: REPL の `help` が組み込みコマンドの使い方一覧ではなく、キー `help.builtInCommandUsages` をそのまま表示していた問題
- `sync-setup` が書き出す招待ファイルを所有者のみ読み書き可（0600）に変更

### 0.3.6

対応拡張: **0.96.4**

**互換性のない変更:** `/v1/exec`、`/v1/hub/rpc`、`/v1/daemon/shutdown` を HTTP で直接呼んでいる場合（curl やスクリプト）、ローカルの door トークンを送らないと動かなくなります。

- localhost の door（`127.0.0.1:17653`）のセキュリティを修正。これまでは CORS がすべてのオリジンを許可していたため、ブラウザで開いた任意の Web ページから `/v1/exec` で BMXt のコマンドを実行できた
- CLI 専用の経路は、`~/.config/bmxt/door-token`（door の所有者が作成。Unix は 0600）の値を `Authorization: Bearer` で送ることを必須にし、`Origin` 付きのリクエストを拒否する
- CORS は拡張機能のオリジン（`chrome-extension://`、`moz-extension://`）だけに許可し、対象も hello と handshake offer に限定。Web ページのオリジンは拒否する
- すべての経路で、`Host` が `127.0.0.1:17653` / `localhost:17653` 以外なら拒否する（DNS rebinding 対策）
- `bmxt exec`、`bmxt mcp`、REPL の attach、`daemon -close` は自動でトークンを送る。古い `bmxt` クライアントから新しい常駐側を呼ぶと、更新または再起動を案内する 401 になる。新しいクライアントから古い常駐側はそのまま使える
- `config.json`（Family の seed）を所有者だけが読み書きできる状態で保存するようにした（Unix は 0600、config ディレクトリは 0700）。権限が緩い既存ファイルは読み込み時に直す
- 拡張機能の変更は不要

### 0.3.5

対応拡張: **0.96.4**

- MCP ツール `tab_shot` を追加（DOM 模式図 JPEG と操作 path の一覧）
- エージェント向けの確認ループを整備（tab_shot → 操作 → 再確認）。必要に応じて dom_list も併用

### 0.3.4

- コマンド処理をcoreへ統合し、拡張機能とのギャップを解消（nav / dom ほか）
- ページ閉じ（close）のマルチピア対応とpickerを整備
- domコマンドに遅延および無限スクロール対応を追加
- バージョン表示、および拡張機能とのバージョン整合確認を実装
- CLIでのピアデータ漏れを修復
- 接続中ハブの種類を明記
- ブラウザ間メッシュ接続の復帰処理を堅牢化

### 0.3.3

- CLIとdaemonの関係性および動作を整理

### 0.3.2

- CLIとdaemonの関係性および動作を整理

### 0.3.1

- MCP stdio ファサード（`bmxt mcp`）を追加（`bmxt_run` および型付き tools）
- 接続ホスト daemon を追加（`bmxt daemon -start` / `-close`）
- daemon 停止を OS 非依存化（`POST /v1/daemon/shutdown` · Windows 含む）
- プロセス管理 `bmxt system -list` / `-close <pid>` を追加

### 0.3.0

- MCP stdio ファサード（`bmxt mcp`）を追加（`bmxt_run` および型付き tools）
- 接続ホスト daemon を追加（`bmxt daemon -start` / `-close`）
- daemon 停止を OS 非依存化（`POST /v1/daemon/shutdown` · Windows 含む）
- プロセス管理 `bmxt system -list` / `-close <pid>` を追加

### 0.2.0

- MCP stdio ファサード（`bmxt mcp`）を追加（`bmxt_run` および型付き tools）
- 接続ホスト daemon を追加（`bmxt daemon -start` / `-close` / `-list`）
- daemon 停止を OS 非依存化（`POST /v1/daemon/shutdown` · Windows 含む）

### 0.1.0

- BMXtCLI 初回公開タグ
