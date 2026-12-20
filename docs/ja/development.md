# 開発

<a id="development-ja"></a>

## 開発


依存関係のインストール後、開発ビルドを起動します（手順の全体像は **Development startup** / **開発時の起動** を参照）。

```bash
pnpm install --frozen-lockfile        # pnpm-lock.yaml があるときはこちら
pnpm run dev   
```

`pnpm run dev` は **`wxt`**（ウォッチ付き開発ビルド）で、**`.output/chrome-mv3-dev`** を更新します。作業中はターミナル上のプロセスを止めずに置いておきます。

**`shared/manifest/bmxt-codegen.json`** を編集したときは、拡張を再読み込みする前に **`pnpm run codegen`** を実行し、生成 TypeScript を揃えてください。

<a id="development-startup-ja"></a>

### 開発時の起動

1. **依存関係（JS）:** 初回は **`corepack enable`** のあと、リポジトリ直下で **`pnpm install --frozen-lockfile`**（**`pnpm-lock.yaml`** があるときはこちらを優先）。依存を更新して lockfile を書き換えるときだけ **`pnpm install`**。**postinstall** で **`wxt prepare -c hosts/chrome/wxt.config.ts`** を実行（**`shared/.wxt/types/`** を生成）。**[pnpm 依存関係とセキュリティ](overview.md#pnpm-dependencies-ja)** を参照。
2. **Rust ツールチェーン（コマンドコア）:** `rustup target add wasm32-unknown-unknown` と **`bash scripts/install-wasm-pack.sh`**（wasm-pack **0.15.0** 固定；CI も同じ）。ローカル確認（任意）: **`cargo test -p bmxt-core`**。
3. **Codegen（必要なとき）:** **`shared/manifest/bmxt-codegen.json`** を編集したときは、**`pnpm run codegen`** で **`lib/features/bmxt-core/registry/`**・**`lib/features/dispatch/`**・**`lib/features/builtin-commands/`** の生成物を揃える。
4. **開発サーバ:** リポジトリ直下で **`pnpm run dev`** を実行する（**`build:wasm`** → バックグラウンドサービス → **`wxt`** の順で起動）。**`.output/chrome-mv3-dev`** をウォッチビルドする。**プロセスは終了させず**ターミナルに置いておく。
5. **Chrome に読み込み:** `chrome://extensions` を開き、**デベロッパーモード**をオンにして「パッケージ化されていない拡張機能を読み込む」から **`.output/chrome-mv3-dev`** を指定する（WXT dev が出力するディレクトリ）。
6. **BMXt を開く:** ツールバーの拡張機能アイコンから BMXt ウィンドウを開く。
7. **編集後:** WXT の再ビルドが終わったら、拡張機能カードの「再読み込み」（または BMXt タブの再読み込み）で Service Worker と UI に反映させる。

<a id="testing-ja"></a>

### テスト

**JS/TS** の自動テストは **`tests/`** 配下（`lib/` やリポジトリ直下には置かない）。構成の詳細は **[`tests/README.md`](../../tests/README.md)**。

**E2E のブラウザライフサイクル**（アンパック拡張のロード、`extensionOrigin` 解決、拡張ページを開く）は **[webxdriver](https://github.com/UNRsports/webxdriver)**（`devDependency`、GitHub タグ **`v0.1.0`** 固定）を使います。BMXt 固有（プロンプト／チュートリアル／`.bmxt-*` アサート、**`BMXT_E2E_BROWSER`**、`.output/{chrome,firefox}-mv3` パス）は **`tests/e2e/harness.ts`** に残します。

**関連ドキュメント（散在 README）:**

| ドキュメント | 内容 |
|--------------|------|
| **[`tests/README.md`](../../tests/README.md)** | unit / property / E2E の構成とテスト追加方法 |
| **[`hosts/README.md`](../../hosts/README.md)** | Chrome / Firefox ホストと build／package |
| **[`hosts/firefox/AMO_SOURCE.md`](../../hosts/firefox/AMO_SOURCE.md)** | Firefox AMO ソースキット |
| **[`scripts/fixtures/dispatch/README.md`](../../scripts/fixtures/dispatch/README.md)** | WASM `run` 向け Effect の golden 契約（`effects.json`） |
| **[`shared/manifest/templates/README.md`](../../shared/manifest/templates/README.md)** | コマンド追加テンプレート（閉じた語彙） |
| **[`shared/public/assets/wasm/bmxt-gaze/README.md`](../../shared/public/assets/wasm/bmxt-gaze/README.md)** | 任意の gaze WASM モジュール（ビルド手順） |

<a id="testing-how-to-run-ja"></a>

#### 実行方法

| 対象 | コマンド | 補足 |
|------|----------|------|
| **ユニット + プロパティ（JS/TS）** | **`pnpm test`** | ブラウザ不要。高速。 |
| **Rust / WASM** | **`cargo test -p bmxt-core`** | `pnpm test` には含まれない。 |
| **E2E（Chrome）** | **`pnpm run build:chrome`** → **`pnpm run test:e2e:chrome`** | Headless WebDriver + Chrome for Testing（**webxdriver**）。**`.output/chrome-mv3`** をロード。 |
| **E2E（Firefox）** | **`pnpm run build:firefox`** → **`pnpm run test:e2e:firefox`** | Headless WebDriver + geckodriver（**webxdriver**）。**`.output/firefox-mv3`** をロード。 |
| **E2E（両方）** | **`pnpm run test:e2e:all`** | Chrome → Firefox（ビルドは別途、または **`verify`**）。 |
| **E2E（Family メッシュ）** | **`pnpm run test:e2e:family-mesh`** | Chrome プロファイル 2 つと起動した `bmxt daemon` で A↔B メッシュを確認。**:17653** が空いている必要がある（自分の daemon は先に停止）。`verify` はポートが空いていれば実行する。バイナリは **`BMXT_E2E_BMXT_BIN`**（verify は `$CARGO_TARGET_DIR/debug/bmxt` または `target/debug/bmxt`）。 |
| **E2E（セットアップウィザード）** | **`pnpm run test:e2e:cli-setup`** | 明示実行のみ（`verify` に含まない）。daemon の `/setup` ページ → 引き換え → 6 桁コード → Family 参加 → WebRTC → 設定送信を、`bmxt setup` と同じ hub rpc で確認。**:17653** の空き、**`build:chrome`**、最新の `bmxt`（`BMXT_E2E_BMXT_BIN`）が必要。 |
| **CI と同一の全体ゲート** | **`pnpm run verify`** | manifest / codegen / Rust / WASM / `tsc` / unit / **build** / E2E。 |

ビルド済みなら次の順で十分です:

**全体ゲート（CI と同一）:** **`pnpm run verify`** — manifest / no-fetch / generated → **`cargo test -p bmxt-core`** → **`build:wasm`** → **`tsc --noEmit`** → **`pnpm test`** → **`build:chrome`** + WebDriver E2E → **`build:firefox`** + WebDriver E2E。

| 層 | コマンド | 場所 |
|----|----------|------|
| **TS ユニット** | **`pnpm test`** | **`tests/unit/`** — Node.js `node:test` / `node:assert`。グロブ: `tests/unit/**/*.test.ts`、`tests/unit/**/*.test.mjs`。 |
| **プロパティ** |（**`pnpm test`** に含む） | **`tests/property/`** — **fast-check** + `node:test`（UTF-16/UTF-8 キャレット変換と **TS↔WASM** ホスト入口を含む）。 |
| **E2E** | **`pnpm run test:e2e:chrome`** / **`test:e2e:firefox`** / **`test:e2e:all`** | Headless **WebDriver**（**`tests/e2e/`**、**webxdriver** ライフサイクル + BMXt `harness.ts`）。詳細は **[`tests/README.md`](../../tests/README.md)**。 |
| **Rust / WASM** | **`cargo test -p bmxt-core`** | **`shared/crates/bmxt-core/`** のみ（Cargo 慣例。**`tests/` には置かない**）。 |

**TS ユニットの追加:** **`tests/unit/features/<lib と同じパス>/<name>.test.ts`** に置き、本番コードは **`lib/features/...`** から **`.ts` 付き**で import する。`lib/` 隣へのコロケートはしない。

<a id="testing-e2e-coverage-ja"></a>

#### E2E がカバーすること

**`tests/e2e/`** の共有仕様を Chrome / Firefox の両方で実行します（command smoke、`command-matrix.ts`、prompt integrity、CJK キャレット）。ライフサイクルと環境変数は **[`tests/README.md`](../../tests/README.md)**。ブラウザを使わない Effect の golden 契約は **[`scripts/fixtures/dispatch/`](../../scripts/fixtures/dispatch/)**（**[`README`](../../scripts/fixtures/dispatch/README.md)**）。

<a id="project-layout-ja"></a>

### プロジェクト構成（WXT）

| パス | 役割 |
|------|------|
| **`shared/entrypoints/background/`** | Service Worker（`index.ts`）— ウィンドウ起動・`runDispatch`・Effect |
| **`shared/entrypoints/bmxt/`** | 拡張 UI ページ → ビルド後 **`bmxt.html`**（`main.tsx` + `index.html`） |
| **`shared/entrypoints/bmxt-nav-overlay.content/`** | https 向け Nav コンテンツスクリプト |
| **`shared/entrypoints/bmxt-setup.content/`** | door の `/setup` ページ専用の `bmxt setup` 用コンテンツスクリプト |
| **`shared/public/`** | 静的アセット（そのまま同梱）: **`_locales/`**, **`icon.png`**, **`background-services.js`**, **`bmxt_core_bg.wasm`**（**`build:wasm`** で生成） |
| **`shared/crates/bmxt-core/`** | Rust/WASM コマンドコア（parse、レジストリ、cmd `run`、compound/pipe 計画、tabs-picker 計画） |
| **`shared/lib/wasm/bmxt-core/`** | wasm-pack グルー（`bmxt_core.js` + `.wasm`） |
| **`hosts/chrome/`**, **`hosts/firefox/`**, **`hosts/cli/`** | ホスト別 WXT 設定（Firefox AMO キット含む）と端末 Family peer — **[`hosts/README.md`](../../hosts/README.md)** · **[端末 CLI peer](commands/cli.md#terminal-cli-peer-ja)** |
| **`shared/lib/features/`** | 機能モジュール（下表参照） |
| **`tests/`** | JS/TS テストのみ（unit / property / headless WebDriver E2E。**[テスト](#testing-ja)**・**[`tests/README.md`](../../tests/README.md)**）。Rust は **`shared/crates/bmxt-core/`** |
| **`shared/manifest/bmxt-codegen.json`** | コマンドレジストリ + Effect スキーマ（単一ソース。**`pnpm run codegen`**）。テンプレート: **[`shared/manifest/templates/README.md`](../../shared/manifest/templates/README.md)** |
| **`scripts/fixtures/dispatch/`** | WASM `run` 向け Effect golden — **[`README`](../../scripts/fixtures/dispatch/README.md)** |
| **`pnpm-lock.yaml`** | lockfile — **`pnpm install --frozen-lockfile`** でインストール |
| **`site/`** | GitHub Pages — プライバシーポリシー（`index.html`）、ウェルカム（`welcome.html`, `welcome-content.json`, `welcome/` 画像） |
| **`docs/`** | プロジェクト文書（コマンド仕様、アーキテクチャ、開発） |
| **`.output/`** | ビルド出力（gitignore）: **`chrome-mv3`** / **`firefox-mv3`**, **`bmxt-<ver>-chrome.zip`** / **`bmxt-<ver>-firefox.zip`**（**`package`** / **`package:chrome`** / **`package:firefox`**） |

**ビルドスクリプト:** **`pnpm run build`** は Chrome と Firefox の**両方**をビルドします（WASM は一度だけ）。単一ターゲットには **`build:chrome`** / **`build:firefox`** を使ってください。**`package`** は両方を zip；**`package:chrome`** / **`package:firefox`** は片方のみ。**`verify`** は **`build:chrome`** → Chromium E2E。**`postinstall`** は **`wxt prepare -c hosts/chrome/wxt.config.ts`** を実行します。WASM バイナリ上限: **≤ 1024 KiB（1 MiB）**（`scripts/build-wasm.mjs` / `benchmark:launch`）。気づかないうちの肥大化を防ぐプロジェクトの取り決めで、ブラウザやストアの上限ではありません。

<a id="main-sources-ja"></a>

### 主なソース

- `entrypoints/bmxt/` — 拡張ページ（`main.tsx` + `index.html`；`BmxtTerminal` をマウント）
- `entrypoints/background/` — Service Worker
- `entrypoints/bmxt-nav-overlay.content/` — https 向け content script
- `entrypoints/bmxt-setup.content/` — door の `/setup` ページ専用（`bmxt setup`）
- `bmxt-ui.css` — ウィンドウ用スタイル
- `wxt.config.ts` — manifest オーバーライド
- `lib/features/bmxt-window/` — BMXt ウィンドウのメイン UI（`bmxt-terminal.tsx`、セッションログ／履歴フックなど）
- `lib/features/cli-setup/` — 拡張側の `bmxt setup`（引き換え、セットアップセッション、設定受信、セットアップ前の退避）
- `lib/features/side-picker/` — 横並びピッカー列の共有 UI（パネルホスト・`PickerListShell`・`usePlainPickerKeyboard`・interaction kernel・ラッパ・**`tree/`**）
- `lib/features/bookmark/` — ブックマーク一覧／ツリーピッカー／送信（`bookmark-picker-wrapper.tsx`、fold、`submitConstructedLine`）
- `lib/features/history/` — 履歴一覧／ツリーピッカー（`history-picker-wrapper.tsx`、月→日→訪問 fold）
- `lib/features/release-notes/release-notes.json` — アプリ内バージョンアップ通知の変更内容（キーは `package.json` の `version` と一致させてメンテ）
- `lib/features/welcome/` — ウェルカムタブ URL 組み立てと更新フック（ホストされた **`site/welcome.html`** を開く；コンテンツは **`site/`** のみ）
- `lib/features/support/` — ウィンドウ内サポートリンク（公式サイト / NotebookLM マニュアル；表示名のみ；通常ブラウザタブで開く）
- `lib/features/extension-storage/` — ストレージキーと上限（Service Worker と UI の両方から参照）
- `lib/features/tabs/` — タブピッカー（`tabs-picker-wrapper.tsx`、`tabs-url-list-picker.tsx`、`use-tab-picker-controller.ts`、`picker-rows.ts`、keyboard 拡張など）
- `lib/features/prompt-effects/` — 任意の打鍵 FX（`prompt-fire`）；Firefox は候補メニュー開中 **menu-lite**
- `crates/bmxt-core/` — Rust/WASM コマンドコア；`lib/features/bmxt-core/` — TS ホスト（`wasm-host` / `dispatch` / tabs-picker ラッパ）
- `lib/features/dispatch/` — **`effect-types.ts`** / 生成ディスパッチ・**`handlers/effects/`** で Chrome 実行
- `lib/features/builtin-commands/` — Tab / IME 用生成物（`completion-fallback.ts`・`command-subcommands.gen.ts`）。Enter continuation の正本は Rust `promptPrefix`
- `lib/features/page-dom/` — DOM 注入ヘルパー（`dom -list`）
- `lib/features/search/` — search モード（`search -list`）、横断 **`--all`**、**`--history`** / **`--bookmark`** 用のメモリ内メタデータキャッシュ（`search-cache-store`；行に `bookmarkId`／訪問メタデータを保持）
- `lib/features/sync/bus/apply-remote-bookmarks-ops.ts` — ピア **`bookmarks_ops`** ハンドラ
- `lib/features/backup/` — ブラウザのブックマーク／履歴 ZIP バックアップ＆復元（`bmxt-browser-backup/`）
- `lib/features/snapshot/` — Markdown snapshot（`snapshot -save`）、Vault／bundled 保存、**`search -list --snapshot`**
- `lib/features/bmxt-rule/` — **bmxtRule** 規格（`bmxt-rule/1`）と adapter
- `lib/features/command-line/list-output/` — **`-list`** 規格と plain 整形（`ListResult`、`bmxt-list/1`）
- `lib/features/command-line/inter-command/` — 閉じたコマンド間語彙の索引
- `manifest/templates/` — 新コマンドテンプレート
- `lib/features/command-line/list-commands/` — **`-list` producer レジストリ**（`*-list-command.ts` プラグイン、`tryRunPlainListCommand`）
- `lib/features/command-line/commands/` — **`CommandEntry`** レジストリ（`runCommand`）、null シンクリダイレクト
- `lib/features/command-line/command-output.ts` — stdout/stderr チャネルとセッションログ符号化（Rust: `bmxt_core::CommandOutput`）
- `hosts/cli/src/command_io.rs` — CLI `CommandIo` + `InteractionMode`（Interactive / NonInteractive `exec`）
- `hosts/cli/src/shell.rs` — CLI REPL メイン画面行編集 + 候補オーバーレイ（todo §20）
- `hosts/cli/src/picker/` — CLI ratatui picker（tab / URL / peer / oneshot。拡張 `features/picker/` を独立ミラー）
- `hosts/cli/src/dom_nav_host.rs` — CLI peer の `dom_list` / `nav_control` / `probe_capabilities` host
- `lib/features/sync/bus/apply-remote-dom-list.ts` / `apply-remote-nav-control.ts` / `apply-remote-probe-capabilities.ts` — CLI §17 向け peer RPC ハンドラ
- `lib/features/command-line/pipe/` — パイプ（`|`）チェーンと閉じた consumer レジストリ
- `lib/features/command-line/compound/` — リスト演算子（`&&` / `||` / `;`）、exit status（`EXIT_*`）、逐次実行
- `lib/features/job/` — スコープ別 **`JobRunner`**、キャンセルハンドル、任意のメモリ内監査ログ（`job-audit-memory`）
- `lib/features/nav/` — Nav オーバーレイ機能パッケージ
- `lib/features/translate/` — 翻訳アシスト（`translate -on` / `-off` / `-setting`、`translation-pair.ts`）
- `lib/features/setting/` — 設定ピッカー（`setting -list`、`appearance.ts`、`settings-export.ts`、`settings-external-storage.ts`、`settings-bundle-layout.ts`）
- `lib/features/session/` — ターミナルセッション（`session-input.ts`、インライン候補、`session-bar.tsx`）
- `scripts/build-background-services.mjs` — Service Worker ヘルパーを **`public/background-services.js`** にバンドル

コードを編集すると、開発モードではビルドが更新されるので、拡張の「再読み込み」で反映を確認できます。

<a id="version-upgrade-banner-ja"></a>

### バージョンアップバナーとリリースノート


**拡張機能更新時のウェルカムページ**（通常タブ。ウィンドウ内ブロックとは別）

Chrome が **`install`** または **`update`** を報告したとき、**`entrypoints/background/index.ts`** が **`openWelcomePageOnUpdateIfNeeded`** を呼び、**`openWelcomePageTab`** で **`https://unrsports.github.io/bmxt/welcome.html`** を **バージョンごとに 1 回** 開きます（**`LAST_SEEN_WELCOME_VERSION_KEY`** で記録）。ページは GitHub Pages 上の **`site/welcome-content.json`** を読み込みます。

**手動・プレビュー URL:** `https://unrsports.github.io/bmxt/welcome.html?lang=ja&v=0.96.3` でその版までのエントリを表示。クエリ **`lang`**: `ja` または `en`。クエリ **`v`**: 表示上限の semver（不正値は無視）。**`v`** を省略すると全履歴。**`aboutbmxt`** と更新時の自動表示は、UI 設定の **`lang`** と manifest の **`v`** を付与します。

**ウィンドウ内ウェルカムヒント**（セッションログが空のとき。アップグレードブロック表示時も併記）

アクティブセッションのログが **空** のとき（典型的には BMXt を新規に開いた直後）、プロンプト上に **ウェルカムヒント** を出します。内容はウェルカム文言、`help` 案内、**サポートリンク**、https 注入の注意（`shell.reloadHint` / i18n）。**バージョンアップ** ブロックがある場合も、その **上** に同じヒントを出します。

**サポートリンク**（**0.9.1 以降**。わかりやすい表示のみ。UI に生 URL は出さない）。クリックで **通常ブラウザ窓の新規タブ** を開く（BMXt ポップアップ窓内ではない）。許可 URL は **`lib/features/support/`** に固定:

| 表示（JA） | 行き先 |
|------------|--------|
| **👉️公式サイト** | `https://bmxt.diozy.net/` |
| **👉️マニュアルサポート（notebookLM）** | NotebookLM（`https://notebook.google.com/notebook/…`） |

EN 表示: **👉️ Official site** / **👉️ Manual support (NotebookLM)**。**`aboutbmxt`**（GitHub Pages のウェルカム履歴）とは別経路。

**ウィンドウ内のアップグレードブロック**（アップデート後、BMXt を初めて開いたとき）

拡張機能の **`version`**（**`package.json`**／ビルド後の manifest）が、**`chrome.storage.local`** の **`bmxt_last_seen_extension_version`**（**`LAST_SEEN_EXTENSION_VERSION_KEY`**）と **一致しない** とき、BMXt を開いた **そのバージョンへアップデートしたあとの初回だけ**、次を表示します。

1. 上記の **ウェルカム** ヒント（サポートリンクを含む）。
2. **バージョンアップ** 見出しと、**`release-notes.json`** の日英変更説明。

既存の **セッションログ** は、その **下** に続きます。

**リリース時の作業**

1. **`package.json`** の **`version`** を上げる。
2. **`lib/features/release-notes/release-notes.json`** に、**同じバージョン文字列** をキーとするオブジェクトを追加する（**`ja`** / **`en`** の文字列配列。ウィンドウ内アップグレードバナー用）。
3. **`site/welcome-content.json`** の先頭に新オブジェクトを追加する（**`version`**, **`ja`** / **`en`** の配列；画像フィールドは任意）。画像ファイルは **`site/welcome/`** に置く。**`site/`** を GitHub Pages に公開して live と揃える。ユーザーは **`aboutbmxt`** または install/update 後にページを開ける。
4. 同じ箇条書きを **[`docs/ja/changelog.md`](changelog.md)** / **[`docs/changelog.md`](../changelog.md)** の先頭へ追記する（累積履歴。CLI タグと同時出荷するときは対応表も更新）。
5. ビルドして配布する。

**`release-notes.json`** に該当キーが無い場合は、メンテ向けプレースホルダが表示されます。

**実装:** ウェルカムタブ — **`open-welcome-page-tab.ts`**、**`open-welcome-on-update.ts`**、**`welcome-external-url.ts`**。**`aboutbmxt`** — **`cmd/aboutbmxt.rs`**、**`handlers/effects/open-welcome-page.ts`**（同一 **`openWelcomePageTab`**）。ウィンドウ内サポートリンク — **`lib/features/support/`**（`ShellSupportLinks`、許可 URL → **`createTabInNormalBrowserWindow`**）、i18n **`shell.support.*`**。ウィンドウ内バナー — **`use-version-upgrade-banner.ts`**、描画待ち **`bmxt-terminal.tsx`**、UI **`bmxt-shell.tsx`**、スタイル **`bmxt-ui.css`**（`.bmxt-hint a`、`.bmxt-version-upgrade*`）。

