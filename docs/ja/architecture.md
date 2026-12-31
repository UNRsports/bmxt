# コマンド実行アーキテクチャ

<a id="command-execution-architecture-ja"></a>

## コマンド実行アーキテクチャ（現状）


**一覧の真実**は **`manifest/bmxt-codegen.json`**（`commands[]`・`effects[]`・**`uiActions[]`**）です。**`pnpm run codegen`** で TS メタデータ（`table.gen.ts`・`effect-types.ts`・`ui-action-types.ts`・`apply-dispatch.gen.ts`・補完ヘルパ）と Rust 生成物（`crates/bmxt-core/src/generated/`・**`ui_action.rs` 含む**）を再生成します。コマンド意味論の **`run`** は **`crates/bmxt-core/src/cmd/*.rs`**（WASM）、Chrome 副作用は **`lib/features/dispatch/handlers/effects/`**、UI は **`apply-ui-action.ts`**（`UiActionIR`）。Host IR 契約は **`bmxt-host/2`**（`lib/features/command-line/inter-command/`）。TS ホストのコマンド名意味分岐は **`pnpm run verify:host-blind`** で検査します。

**Rust コア優先 · picker はコマンド行を組み立てるだけ。** コマンドに仕様を追加するときは、仕様上可能な限りまず Rust コア（`crates/bmxt-core`: 解析 · 検証 · `HostEffect` / `UiAction` の計画 · 選択の判断）に追加します。動作の正本は型付きのコマンドで、プロンプト · パイプ · `bmxt exec` / MCP のどこからでも同じ結果になります。picker は Rust の答えからそのコマンド行を組み立てて（`lib/features/picker/build-picker-command-line.ts`）送るだけで、GUI 上の縛り（キー操作 · フォーカス · IME · スクロール · レイアウト · 表示中の行）その他やむを得ない事情が無い限り、判断やブラウザ · 同期 API の呼び出しを持ちません。例外を設けるときは、該当箇所のコメントと `_context/todo.md` に理由を書きます。例: Family の取り込みは `tab -pull` で、タブ picker はこの行を組み立てるだけです。規則ファイル: `.cursor/rules/rust-core-first-picker-builds-lines.mdc`。

**ホスト / 拡張 URL 境界**

| 層 | 担当 |
|----|------|
| **コア（WASM + 共有 TS）** | `HostEffect` / 計画 — ブラウザ非依存 |
| **ホストアダプタ** | Chromium の `chrome.*` と Firefox（`browser.*` / `chrome.*`）を同一 IR で接続（**0.8.7 以降**） |
| **拡張ページ URL** | **`lib/features/extension-url/`** — `chrome-extension:` **と** `moz-extension:`。ランタイムは **`chrome.runtime.getURL`** / **`browser.runtime.getURL`** を優先。信頼判定・E2E・テストは **`extensionPageUrl` / `parseExtensionPageUrl`**（**`chrome-extension://…` の直書きはしない**） |
| **特権 SW メッセージ** | **`isTrustedBmxtUiSender`**（`lib/features/extension-permissions/`）— いずれの拡張プロトコルでも `bmxt.html` のみ |

**実行境界:**

```
Enter / RUN_CMD
  → ensureBmxtCore → WASM run / classify
  → { lines | effects | ui | msgs }
       msgs → TS expand-msgs（任意の promptPrefix → setContinuationPrompt）
       effects → applyHostEffects（Chrome/Firefox アダプタ）
       ui → applyUiAction（描画／状態適用のみ・文法再解釈しない）
```

WASM 予算: **`bmxt_core_bg.wasm` ≤ 2048 KiB（2 MiB）**。

<a id="prompt-semantics-sot-ja"></a>

### プロンプト意味の正本（Rust）

**現状（`_context/todo.md` §14）:** Phase **A**–**D** は **完了**。固定トークンの Tab/IME 候補は WASM **`complete(line, cursor)`**、compound eligibility は WASM **`compound_segment_eligibility`**。ホストはライブ UI オーバーレイ（picker producer、`dom -list` 残オプション、page-active モード、IME フィルタ UX）のみ。**`manifest/bmxt-candidate.json`** は **設計・検証用カタログ**（固定トークンのランタイムエンジンではない）。

| 担当 | 責務 |
|------|------|
| **Rust（WASM）** | usage/error の **キー**、Enter **continuation**（`promptPrefix`）、不完全 `-setting` 計画、**`complete`**、compound eligibility、help セクションキー列、プロンプトに「何を出すか」の決定 |
| **TypeScript** | `expand-msgs` / React 描画、不透明 `applyUiAction`、ホスト `handlers/effects/*`（Chrome / Firefox アダプタ） |
| **ホストのみ許容** | ライブ UI 状態（ピッカー開閉、page-active / 翻訳ペアの現在値＝センチネル埋め）、ホスト列挙データ / 結果→msgs 対応、IME のフィルタ UX |

**Enter continuation:** 単独第一トークン（例 `tab`）→ Rust の `msgs` + `promptPrefix: "tab "` → ホスト `setContinuationPrompt`。生成ヘルパ `continuationPromptAfterLoneFirstToken` は **IME 用**のみ（Enter / compound eligibility では使わない）。

**不完全 `-setting`:** 例 `tab -setting` / `dom -setting` / `translate -setting` → msgs + prefix；適用完了 → フィールド付き UiAction。対応表: **`_context/map_command.csv`**。コマンド間経路: **[コマンド間語彙](#inter-command-vocabulary-ja)**。

**Tab / IME 固定トークン:** WASM **`complete(line, cursor)`**（codegen `subcommands` の第一〜第三段）。`resolveImeTokenPicker` は WASM 準備後にこれを呼び、ホスト側フィルタ UX とライブオーバーレイを載せる。**キャレットオフセット（0.8.3 以降）:** JS プロンプトは **UTF-16** インデックス、Rust/`complete` は **UTF-8** バイトオフセット — ホストが **`lib/features/bmxt-core/utf16-utf8-offset.ts`** で変換してから WASM に渡す（CJK でプロンプト表示が消える不具合の修正）。

開発: Rust + **`bash scripts/install-wasm-pack.sh`**（wasm-pack **0.15.2** 固定）、**`pnpm run build:wasm`**、**`cargo test -p bmxt-core`**。Golden Effect 契約: **[`scripts/fixtures/dispatch/effects.json`](../../scripts/fixtures/dispatch/effects.json)**（説明は **[`scripts/fixtures/dispatch/README.md`](../../scripts/fixtures/dispatch/README.md)**）。

タブピッカー計画は WASM 経由の **`runTabsPickerReduce`** 等（詳細は **`tab`** の **タブピッカー — 実装**）。

**UI ホスト:** Enter は WASM 分類が先（`useCommandDispatch`）。コンテキスト専用ゲート（外部設定復旧・session 名入力）のみ TS 側に残します。compound/pipe の**計画**は WASM、**実行ループ**は TS。Effect 系は従来どおり **`RUN_CMD`** → **`SessionPatch[]`**（**[ターミナルセッション状態](commands/lifecycle.md#terminal-session-state-ja)**）。

<a id="inter-command-vocabulary-ja"></a>

### コマンド間語彙（閉じた IR）

コマンド同士は**名前で直結しない**。連絡は次の**閉じた語彙**のみ:

| 経路 | スキーマ / 型 | 役割 |
|------|----------------|------|
| **DispatchBundle** | `lines` \| `effects` \| `ui` \| `msgs` | Rust → ホスト（`run` / `classify` の計画） |
| **ListResult** | `bmxt-list/1` | プレーン `-list` / ピッカー投影 |
| **BmxtRuleStream** | `bmxt-rule/1` | パイプ `|` 段間受け渡し（ListResult から変換） |
| **終了状態** | `0` / `1` / `2` / `127` | compound `&&` / `||` / `;` |

**索引（コード）:** `lib/features/command-line/inter-command/` — 種類マップ・`preferredCommandAddPath()` など。

**原則:** 既存の Effect / UiAction / ListRecordKind / pipe `acceptsKinds` の**再利用を優先**。足りないときだけカタログを**拡張**（**[コマンド追加手順](#command-add-procedure-ja)** と **`manifest/templates/`**）。

<a id="list-commands-registry-ja"></a>

### `-list` 出力レジストリ

**プレーン**の各 `-list` は次の単一パイプラインを共有します（POSIX 風: 1 スキーマ・1 整形・プラグイン式 producer）:

```
トークン行 → matcher（registry）→ ListResult（bmxt-list/1）→ プレーン行（+ サマリー）
                                    ↓
                             bmxtRule ストリーム（bmxt-rule/1）→ パイプ consumer（例: close）
```

| モジュール | 役割 |
|-----------|------|
| **`lib/features/bmxt-rule/`** | **bmxtRule** コマンド間ストリーム（`BmxtRuleStream`、検証、NDJSON、`from-list-result` adapter） |
| **`manifest/bmxt-rule.json`** | kind カタログとフィールドヒント（拡張可能・規格の単一ソース） |
| **`lib/features/bmxt-candidate/`** | **bmxtCandidate** プロンプト候補メニュー規格（catalog loader、validate、provider registry） |
| **`manifest/bmxt-candidate.json`** | 候補メニュー profile、compound/pipe コンテキスト、コマンド zone、data source 一覧 |
| **`lib/features/command-line/list-output/`** | `ListResult` / `ListRecord` 型、`formatListPlainLines`、レガシー TSV、サマリー行 |
| **`lib/features/command-line/list-commands/`** | matcher 表、`matchPlainListCommand`、`tryRunPlainListCommand`、`runPlainListForCommandId`（重い plugin は dynamic import） |
| **`lib/features/<feature>/*-list-command.ts`** | コマンド別 plugin（`fetchListResult` / `formatPlainLines`） |
| **`lib/features/<feature>/*-list-result.ts`** | ドメインデータ → `ListRecord[]` |
| **`lib/features/dispatch/handlers/effects/*-list.ts`** | SW: `runPlainListForCommandId` の薄いラッパ |

**プレーン `-list` の実行経路:**

| コマンド | プレーン | `<list> | picker` |
|---------|----------|------------|
| `tab -list` | `RUN_CMD` → `tabs_list` | UI（`handle-tabs-list.ts`） |
| `dom -list` | `RUN_CMD` → `dom_list` | UI（`handle-dom.ts` → ピッカー列 + `dom-list` ジョブ） |
| `search -list` | `RUN_CMD` → `search_list` | UI（`handle-search.ts` → `search-list` ジョブ） |
| `session -list` | UI → `tryRunPlainListCommand` | UI インライン候補 |
| `setting -list` | UI → `tryRunPlainListCommand` | UI 設定ピッカー列 |

**パイプ:** `lib/features/command-line/pipe/run-pipe-chain.ts` が **`ListResult`** を取得し **`bmxtRule`**（`bmxtRuleStreamFromListResult`）に変換してセグメント間受け渡し。consumer は **`pipe/consumers/registry.ts`** に登録（**`picker`** / **`open`** / **`jump`** / **`move`** / **`new-window`** / **`back`** / **`forward`** / **`reload`** / **`close`** / **`tab -send`** / **`bookmark -remove`** / **`bookmark -move`** / **`bookmark -send`** / **`history -delete`**。種別互換チェック付き — ナビ／close／`move`／`new-window` は **`page.open`**；**`picker`** は producer の **`ListResult`** も必要；**`open`**／**`jump`**／タブ一括は CUI 同等化）。

<a id="bmxt-rule-ja"></a>

### bmxtRule（コマンド間ストリーム）

**bmxtRule** は **パイプ**および将来のコマンド間受け渡し用の構造化ストリーム規格です。スキーマ ID: **`bmxt-rule/1`**。カタログ: **`manifest/bmxt-rule.json`**。

各レコードは **拡張可能な entry 配列**（`[key, value]` の列）を持ち、kind ごとに属性の増減があっても古い consumer を壊しにくくします。

資源の同一性は、事実の **絶対パス**、次に **チャンネル**（`page` / `history` / `bookmark` / `snapshot`）、次に **インスタンス鍵**（`tabId`、`lastVisitTime`、`bookmarkId` と登録名・登録日、snapshot の `store`+`path`）です。同じ URL でもチャンネルごとに別行です。**`url`** は `open` や送信など URL 操作の参照であり、snapshot の同一性ではありません。snapshot の絶対パスは `snapshot://store/path` です。

| kind | ドメイン | 主なキー |
|------|----------|----------|
| **`page.open`** | 開いている http(s) タブ（チャンネル `page`） | `url`, `pageTitle`, `tabId`, `absolutePath`, `channel`, … |
| **`page.window`** / **`page.group`** | タブツリー容器 | `windowId`, `focused`, `label`, … |
| **`bookmark`** | ブックマーク（チャンネル `bookmark`） | `url`, `pageTitle`, `bookmarkId`, `parentId`, `dateAdded`, `absolutePath`, `channel`, … |
| **`bookmark.folder`** | ブックマークフォルダ | `pageTitle`, `bookmarkId`, `parentId`, … |
| **`history`** | 履歴（チャンネル `history`） | `url`, `pageTitle`, `lastVisitTime`, `visitCount`, `absolutePath`, `channel`, … |
| **`markdown.file`** | 保存済み snapshot（チャンネル `snapshot`） | `absolutePath`, `pageTitle`, `path`, `store`, `fileName`。`url` は元ページの参照 |
| **`search.hit`** | 検索ヒット（正確なチャンネルで remap） | `url`, `pageTitle`, `source`, `channel`, `absolutePath`, … |
| **`dom.node`** / **`dom.notice`** | DOM 一覧行 | tag / path / notice など |
| **`session.row`** | ターミナルセッション | session id / 表示名など |
| **`setting.field`** | UI 設定行 | field id / value など |

正本カタログ: **`manifest/bmxt-rule.json`**（および **`inter-command/vocabulary.ts`** の **`LIST_KIND_TO_BMXT_RULE_KIND`**）。

**ランタイム:** パイプ段はメモリ上の **`BmxtRuleStream`**（JSON と同型）を渡します。NDJSON は fixture・export・テスト用（**`lib/features/bmxt-rule/fixtures/`**）。**単独 `-list`** は従来どおり人間向けプレーン行（**`bmxt-list/1`**）；**複数段 `|`** のときだけ段間で bmxtRule を使います。ピッカー／プレーン整形用の **`ListResult`** は残し、**`lib/features/bmxt-rule/adapters/from-list-result.ts`** および feature 別ヘルパ（例: **`tabs-bmxt-rule.ts`**）で変換します。

**新規 `-list` producer** — **[コマンド追加手順](#command-add-procedure-ja)** のチェックリストを参照。

<a id="bmxt-candidate-ja"></a>

### bmxtCandidate（プロンプト候補メニュー）

**bmxtCandidate** はプロンプト上の **インライン浮動候補メニュー**（Tab 補完・continuation・入力に連動した絞り込み）の規格です。スキーマ ID: **`bmxt-candidate/1`**。カタログ: **`manifest/bmxt-candidate.json`**。

| レイヤ | 役割 |
|--------|------|
| **Profile** | tier（`first` / `second` / `third` / `rest`）、filter（閉=`prefix`、開=`contains`）、開閉トリガ、確定キー |
| **Segment contexts** | **`&&` / `||` / `;` / `|`** の直後にどの候補集合を出すか |
| **Command zones** | コマンド別 tier 結び付け（manifest 固定トークン + runtime provider） |
| **Data sources** | コマンドが参照してよいブラウザ／UI 事実 |

**複合・パイプ:** **リスト演算子**（`&&` / `||` / `;`）の直後は **active compound segment** が **第一 tier** にリセット（新行と同様）。セグメント内の **`|`** では **pipe stage 0** は通常のコマンド zone（例: `tab -list`）、**stage 1+** は **`registry.pipeConsumers`**（`picker` / `back` / `forward` / `reload` / `close` / `c` / `tab`）。演算子直後の空 tail で Tab を押すとメニューを開く（`scanCompoundSegmentSpans` + `resolveActiveCommandSegment`）。

**ランタイム data source**（`commands[].zones` で宣言）:

| source id | ドメイン | 主な用途 |
|-----------|----------|----------|
| **`browser.openTabUrls`** | 開いている http(s) タブ | `tab -moveurl`、`search -list` pattern、`dom -list` pattern |
| **`browser.openTabTitles`** | タブタイトル | tabId ラベル、search pattern ヒント |
| **`browser.tabIds`** | タブツリー ID | `group new`、`snapshot -save` |
| **`browser.windowLabels`** | ウィンドウ行 | `snapshot -save` ラベル |
| **`browser.tabGroupLabels`** | グループ行 | `snapshot -save` ラベル |
| **`browser.historyUrls`** / **`browser.historyTitles`** | 履歴 | rest tail の URL／タイトル補完 |
| **`ui.commandHistory`** | プロンプト履歴 | `search -list` pattern、`session -new` 名前ヒント |
| **`ui.sessionNames`** | セッション表示名 | `session -switch` / `-new` / `-setting-name` |

**合成規則:** カーソル tier に対し `commands[].zones` を `when` で絞り、各 **`sources[]`** の値を **順序保持で重複除去**し、メニュー表示中は profile の **filter** を毎キー入力で適用。

**ランタイム:** 固定トークン（第一〜第三段）は WASM **`complete`**。**`resolveImeTokenPicker`** がホスト側フィルタ UX とライブオーバーレイ（picker producer、`dom -list` 残オプション、page-active）を載せる。**`manifest/bmxt-candidate.json`** と **`lib/features/bmxt-candidate/`** は **設計・検証用カタログ**と任意のライブ provider 差し込み口であり、固定トークンのランタイムエンジンではない。**`BMXT_CANDIDATE_PROVIDERS`** は将来 Chrome/UI 動的候補のみを供給しうる。

**固定トークン候補の追加** — **`manifest/bmxt-codegen.json`** の `subcommands` を更新（codegen → WASM レジストリ + `command-subcommands.gen.ts` フォールバック）。zone / dataSource の文書化は **`manifest/bmxt-candidate.json`** を同期更新。

**`exit`:** **`exit_pane`** Effect → **`exitSession`** / **`closeWindow`** patch。最後の 1 セッションでは BMXt ウィンドウ close + 旧 storage 掃除（**[BMXt プロセスのライフサイクル](commands/lifecycle.md#bmxt-process-lifecycle-ja)**）。

- **`manifest/bmxt-codegen.json`** — コマンド一覧・**`commands[].subcommands`**・Effect スキーマ・TS ハンドラ配線の単一ソース（**`pnpm run codegen`**）
- **`manifest/bmxt-sync-wire.json`** — [BMXT-WIRE/2](spec/bmxt-wire.md) の Family 通信スキーマ（codegen）
- **`manifest/bmxt-snapshot.json`** — [BMXT-SNAPSHOT/1](spec/bmxt-snapshot.md) の snapshot 形式と上限（codegen）
- **`crates/bmxt-core/`** — Rust `cmd/*.rs` + 計画；**`lib/features/bmxt-core/`** — TS WASM ホスト（`registry/` メタデータ、tabs-picker ラッパ）
- **`lib/features/bmxt-window/`** — BMXt ウィンドウのメイン UI（ログ、プロンプト、IME、ピッカー起動）
- **`lib/features/cli-setup/`** — 拡張側の `bmxt setup`: 引き換えプロトコル（ECDH P-256 / SAS）、SW のセットアップ用ポート、セットアップセッション、1 回限りの設定受信、`setting -restore-setup` 用の退避
- **`lib/features/side-picker/`** — 横並びピッカー列の共有 UI（パネルホスト、`PickerListShell`、`usePlainPickerKeyboard`、interaction kernel、ラッパ）
- **`lib/features/extension-storage/`** — ストレージキーと上限
- **`lib/features/page-dom/`** — DOM 注入ヘルパー（`dom -list`）
- **`lib/features/snapshot/`** — Markdown snapshot（`snapshot -save`、`-watch`、`-scan`、`-read`、取得ルール、`--open-url` / `--open-file`）、IndexedDB の保存先（`snapshot-db.ts`）と vault／同梱／CLI bridge の写し、**`search -list --snapshot`**。拡張の `--open-file` は同じ PC の CLI が実行する
- **`lib/features/file-transfer/`** — CLI とのファイル分割転送（`file_transfer`）。待ち行列、進捗、中止、失敗理由。状態機械は Rust の `crates/bmxt-core/src/file_transfer.rs`、CLI 側は `hosts/cli/src/file_transfer.rs`
- **`lib/features/bmxt-rule/`** — **bmxtRule** ストリーム（`bmxt-rule/1`、検証、serialize、adapter）
- **`manifest/bmxt-rule.json`** — bmxtRule kind カタログ
- **`lib/features/bmxt-candidate/`** — **bmxtCandidate** 規格（catalog、validate、provider registry）
- **`manifest/bmxt-candidate.json`** — 候補メニュー profile・segment contexts・command zones
- **`lib/features/command-line/list-output/`** — **`-list`** 出力規格（`ListResult`、`bmxt-list/1`）プレーン表示
- **`lib/features/command-line/inter-command/`** — 閉じたコマンド間語彙の索引
- **`manifest/templates/`** — 新コマンド checklist / 再利用例
- **`lib/features/command-line/list-commands/`** — **`-list` producer レジストリ**（`tryRunPlainListCommand`）
- **`lib/features/command-line/commands/`** — **`CommandEntry`** レジストリ（`runCommand`）、null シンクリダイレクト、plain-list 合成
- **`lib/features/command-line/command-output.ts`** — stdout/stderr チャネルとセッションログ符号化（Rust: **`bmxt_core::CommandOutput`**）
- **`hosts/cli/src/command_io.rs`** — CLI 集約シンク + **`InteractionMode`**（Interactive REPL / NonInteractive `exec`）
- **`hosts/cli/src/shell.rs`** / **`picker/`** / **`dom_nav_host.rs`** — CLI REPL 候補オーバーレイ · ratatui picker · peer `dom`/`nav` RPC（todo §17–§20）
- **`lib/features/sync/bus/apply-remote-dom-list.ts`** / **`apply-remote-nav-control.ts`** / **`apply-remote-probe-capabilities.ts`** / **`apply-remote-snapshot.ts`** — 遠隔 `dom` / `nav` / probe / `snapshot` 用 peer ハンドラ
- **`lib/features/command-line/pipe/`** — パイプ（`|`）チェーン（**`pipe/consumers/`** レジストリ · 閉じた語彙）
- **`lib/features/command-line/compound/`** — リスト演算子 **`&&` / `||` / `;`**、exit status（`EXIT_*`）、逐次実行
- **`lib/features/nav/`** — nav オーバーレイ（**[Nav モード](commands/nav.md#nav-mode-ja)**）
- **`lib/features/translate/`** — 翻訳アシスト（**[`translate`](commands/translate.md#translate-ja)**）
- **`lib/features/setting/`** — UI 言語・外観（`setting -list`、zip 入出力、外部バンドル、CLI bridge（`settings-bridge-storage.ts`、`storage-bridge-client.ts`、`cli-relay.ts`）、`log-level.ts`、`bmxt_ui_settings_v1`、`bmxt_ui_settings_storage_v1`）；**[`setting`](commands/setting.md#setting-ja)** 参照
- **`lib/features/security/`** — BMXt-gate のホスト、パスワード金庫、承認待ちと一括許可、読み取り許可、監査記録、`[sync]` 活動
- **`lib/features/prompt-link/`** — Family / CLI 接続を持つプロンプト窓へバックグラウンドの処理を中継する
- **`lib/features/prompt-log/`** — メモリ上のログ記録と `setting -log-export`
- **`lib/features/session/`** — ターミナルセッション（`session -list` / `-switch` インライン候補、セッションバー）；**[`session`](commands/session.md#session-ja)** 参照
- **`lib/features/job/`** — スコープ別 **`JobRunner`**、キャンセルハンドル、任意のメモリ内監査ログ；**[ジョブ実行](#job-execution-ja)** 参照
- **`entrypoints/bmxt-nav-overlay.content/`** — https 向け WXT コンテンツスクリプト（nav オーバーレイ、snapshot 監視、snapshot ルール選択）
- **`entrypoints/bmxt-setup.content/`** — door の `/setup` ページ用の静的コンテンツスクリプト（`bmxt setup` の引き換え。機能コードは `lib/features/cli-setup/`）
- **`lib/features/dispatch/`** — 生成ディスパッチ + **`handlers/effects/`**
- **`lib/features/builtin-commands/`** — Tab 補完・IME/eligibility 用生成物（Enter continuation の正本は Rust `promptPrefix`）
- **`entrypoints/background/index.ts`** — **`run-cmd`** ジョブ（**`persist: false`**）で `RUN_CMD` → `runDispatch` / `applyHostEffects` → **`SessionPatch[]`** を UI に返す（`exit` → `exit_pane` patch；最後の 1 セッション → `closeWindow` + 旧 storage 掃除）

manifest やコマンド実装を変えたら **`pnpm run codegen`** のあと **`pnpm run verify:manifest`** / **`pnpm run check:generated`** を実行し、必要なら **`pnpm run build`** してください。

<a id="job-execution-ja"></a>

### ジョブ実行（バックグラウンド処理）


キャンセル可能な長時間処理は **`lib/features/job/`** の **`JobRunner`**（スコープ id ごと）で実行します。BMXt UI では各ターミナルセッション id がスコープ、Service Worker では予約スコープ **`__background__`**（ほとんどの `RUN_CMD`）、タブピッカー追従更新は **`__terminal__`** です。

| ジョブ種別 | 典型スコープ | 上書き方針 | 起動箇所 |
|------------|--------------|------------|----------|
| `search-list` | セッション id | cancel-previous | `bmxt-shell.tsx`（`search -list … | picker`） |
| `dom-list` | セッション id | cancel-previous | `bmxt-shell.tsx`（`dom -list … | picker`） |
| `run-cmd` | `__background__` | parallel | `entrypoints/background/index.ts` |
| `tab-picker-refresh` | `__terminal__` | coalesce-latest | タブピッカー追従更新 |

**キャンセル:** プロンプトの **`Ctrl+C`**、走査中の **`* -exit -list`**、同一スコープで同種ジョブを再開始（**cancel-previous** 種別）。ビジー中のプロンプトでの **`Ctrl+C`** は、そのコマンドのファイル転送も中止する（`command-busy/busy-transfer.ts`）。

**任意の監査ログ:** BMXt UI タブでのみ、完了ジョブをメモリ内トレイル（`job-audit-memory`、スコープごとに間引き）へ保持することがある。Service Worker はこのモジュールを読み込まない — バックグラウンド **`run-cmd`** は **`persist: false`**。

**search 走査進捗:** **`search -list`** の進捗行はアクティブシェル内で **`requestAnimationFrame`** バッチ（`use-batched-search-loading-progress.ts`）し、全セッションペインの再描画を抑える。結果確定時に search ピッカーへマージする。

**実装:** **`job-types.ts`**、**`job-runner.ts`**、**`job-handle.ts`**、**`use-session-job-runner.ts`**、**`dispatch-context-from-job.ts`**、任意の監査は **`lib/features/job/db/job-audit-memory.ts`**。

<a id="add-new-built-in-command-ja"></a>

### 組み込みコマンドの追加

起点は **[`shared/manifest/templates/new-command.checklist.md`](../../shared/manifest/templates/new-command.checklist.md)**（語彙優先）。テンプレート一覧: **[`shared/manifest/templates/README.md`](../../shared/manifest/templates/README.md)**。詳細は **[コマンド追加手順](#command-add-procedure-ja)**。


1. 既存 Effect / UiAction / list kind の**再利用を優先**（`manifest/templates/`）。
2. **`manifest/bmxt-codegen.json`** を編集、または **`pnpm run new:command -- <module> <name> [aliases...]`**。
3. **`crates/bmxt-core/src/cmd/<module>.rs`** に **`run`** を実装。閉じた語彙で足りないときだけ TS 実行器を拡張。
4. **`pnpm run codegen`** / **`build:wasm`** のあと **`verify:manifest`** / **`check:generated`**。

<a id="command-add-procedure-ja"></a>

### コマンド追加手順


- **語彙優先:** **[コマンド間語彙](#inter-command-vocabulary-ja)** に従う。起点は **[`shared/manifest/templates/new-command.checklist.md`](../../shared/manifest/templates/new-command.checklist.md)**（決定木 + チェックリスト；一覧は **[`shared/manifest/templates/README.md`](../../shared/manifest/templates/README.md)**）。例: **`command-reuse-effects.example.rs`**、**`command-reuse-ui-action.example.rs`**、**`command-list-producer.steps.md`**、**`pipe-consumer.steps.md`**。
- **コマンドラインのトークン仕様:** 追加・変更時は **[コマンドラインのトークン仕様（第一・第二コマンド）](commands.md#command-line-token-model-ja)** と **`.cursorrules`** に従う。第二トークン必須のとき、単独第一トークンの **Enter** は Rust の **`msgs` + `promptPrefix`**（`require_second_token` / `msgs_with_prompt`）で返す — TS 側に Enter continuation を足さない。第二トークンの **Tab** 候補は **`command-subcommands.gen.ts`**（manifest **`subcommands`**）。詳細: **[プロンプト意味の正本（Rust）](#prompt-semantics-sot-ja)**。
- **真実のデータは 1 箇所:** **`manifest/bmxt-codegen.json`**。生成物は手編集しない（**`pnpm run codegen`**）。
- **手順（推奨）:** **`pnpm run new:command -- <module> <canonical_name> [aliases...]`** — **`crates/bmxt-core/src/cmd/<module>.rs`** と manifest を更新し codegen。続けて **`manifest/templates/`** の例で **`run`** を実装。
- **再利用パス（推奨）:** 既存 **`HostEffect`** / **`UiAction`** / list kind のみ返す — **新しい TS 実行器は書かない**。i18n・README・**`_context/map_command.csv`** を更新。
- **拡張パス（必要なときだけ）:**
  - **Effect:** `effects[]` → codegen → **`handlers/effects/<tsHandlerFile>.ts`**
  - **UiAction:** `uiActions[]` → codegen → **`crates/bmxt-core/src/generated/ui_action.rs`** / **`ui-action-types.ts`** + 手書き **`apply-ui-action.ts`**（`ir.rs` は生成 `UiAction` の re-export のみ。enum をそこに足さない）
  - **List / pipe kind:** `list-output/types.ts` + **`inter-command/vocabulary.ts`** + **`manifest/bmxt-rule.json`** + adapter / consumer
- **検証:** **`verify:manifest`** / **`verify:host-blind`** / **`check:generated`** / **`check:cli-command-io`**（todo §15.4）/ **`check:security-host-blind`**（todo §38.I）/ **`check:sync-host-blind`** / **`check:dispatch-host-blind`** / **`check:wire-destructive`** / **`cargo test -p bmxt-core`** / **`build:wasm`** / **`tsc`** / **`pnpm test`** / **`pnpm run build`**。
- **BMXt POSIX Profile（todo §15）:** **`EXIT_*`** のみ · 成功→stdout / 診断→stderr · picker / ask は Interactive のみ · CLI は **`CommandIo`** · パイプは閉じた consumer + **`bmxtRule`**。Built-in Commands の Profile 節と [`new-command.checklist.md`](../../shared/manifest/templates/new-command.checklist.md) を参照。
- **compound / pipe:** 計画は WASM、実行ループは **`command-line/`**。パイプ段間は **bmxtRule のみ**（コマンド名直結禁止）。

#### Manifest `commands[].subcommands`（第二／第三トークン）

各 **`commands[]`** 行に **`subcommands`** を必ず含める（第二トークン族が無いコマンドは **`[]`**）。非空配列は **正式な第二トークン**（`head`。通常は `-` 始まり。コマンド別マニュアル用のリテラル **`help`** も可）、その head 後の任意の **固定第三トークン**（`trailingTokens`）、任意の **`tail`** ヒント（**`none`** | **`rest_http_url`** | **`rest`**）を宣言する。dispatch 意味は **`crates/bmxt-core/src/cmd/<module>.rs`** に書き、各 **`head`** を manifest と**同一の文字列リテラル**で参照する（**`pnpm run verify:manifest`**。例外の **`help`** は **`help_cmd.rs`** で中央処理）。

**`pnpm run codegen`** は **`lib/features/builtin-commands/command-subcommands.gen.ts`**（Tab / IME ヘルパ）を出す。**Enter** continuation 自体の正本は Rust（`promptPrefix`）。新規の第一＋第二族は **`manifest/templates/command-with-subcommands.example.json`** をコピーする。

##### 第二／第三トークンの追加チェックリスト

1. **`manifest/bmxt-codegen.json`** の **`subcommands`** を **`[]`** または **`{ head, trailingTokens?, tail? }`** の列に設定する。
2. **`pnpm run codegen`**（**`command-subcommands.gen.ts`** / **`table.gen.ts`** を再生成）。
3. **`crates/bmxt-core/src/cmd/<module>.rs`** で **`run`** を実装し、各 **`head`** を manifest と同じ文字列リテラルで参照する。
4. head 後の **第三**固定トークンを Tab 補完するなら生成 **`listThirdTokenCandidates`** を使う（必要ならシェル側に completion zone を足す）。
5. **`pnpm run verify:manifest`** / **`check:generated`** / **`pnpm exec tsc --noEmit`**、必要なら **`pnpm run build`**。

**手書きの `handlers/effects/*.ts`:** codegen の対象外。**`-list`** effect は **`runPlainListForCommandId`** を呼び、整形を重複させない。

#### プレーン `-list` producer の追加

詳細は **`manifest/templates/command-list-producer.steps.md`**。要点:

1. **`lib/features/<feature>/`** に **`*-list-result.ts`**（domain → `ListResult`）と **`*-list-command.ts`**（`ListCommandEntry`）を追加。**`list-output/`** の整形ヘルパを再利用し、既存 **`ListRecordKind`** を優先。
2. **`list-commands/registry.ts`** の **`LIST_COMMAND_MATCHERS`** と **`loadListCommandEntry`** に登録。
3. SW が要る場合は Effect + **`runPlainListForCommandId`**。UI のみなら **`runtime: "ui"`** + **`tryRunPlainListCommand`**。
4. 新 kind は **`ListRecordKind`** / vocabulary / **`bmxt-rule.json`** / adapter まで一式。
5. manifest / Rust `cmd` / `<list> | picker` 経路 / i18n / **`_context/map_command.csv`** を更新。

**アーキテクチャ:** コマンド意味論・プロンプト意味（usage キー / `promptPrefix` / 不完全 `-setting`）は **Rust/WASM（`crates/bmxt-core`）**、描画ホスト・host Effect 執行（Chrome/Firefox アダプタ）は **TypeScript**。正本は **manifest + codegen**。詳細: **[プロンプト意味の正本（Rust）](#prompt-semantics-sot-ja)**。

