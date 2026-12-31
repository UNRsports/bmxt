# 概要と主要仕様

<a id="technical-overview-ja"></a>

## 技術概要


以下は技術仕様の概要です。ツールバーの拡張アイコンから BMXt ウィンドウを開き（既に開いていれば前面へ）、タブ・ウィンドウ・タブグループの操作や URL 一行ナビゲーションをコマンドラインから行えます。[WXT](https://wxt.dev/)（Manifest V3）でビルドしています。エントリポイントは **`shared/entrypoints/`**、静的アセットは **`shared/public/`**（**`_locales/`** 含む）、manifest 上書きは **`hosts/*/wxt.config.ts`**、出力は **`.output/`** です。

**リポジトリ配置（マルチブラウザ）:**

| パス | 役割 |
|------|------|
| **`shared/`** | ブラウザ非依存ソース — エントリポイント、`lib/`、Rust/`bmxt-core` WASM、`public/`、コマンド `manifest/` |
| **`hosts/chrome/`** | Chrome MV3 WXT 設定（**`pnpm run build:chrome`**；**`verify`** / CWS） |
| **`hosts/firefox/`** | Firefox MV3 WXT 設定 + **[AMO ソースキット](../../hosts/firefox/AMO_SOURCE.md)** |
| **`hosts/cli/`** | 端末 Family peer（`bmxt` バイナリ；WebRTC DataChannel）— **[端末 CLI peer](commands/cli.md#terminal-cli-peer-ja)** · [`hosts/cli/README.md`](../../hosts/cli/README.md) |

**配置:** コマンド意味論（parse / レジストリ / パイプ計画など）は **Rust → WASM**（`shared/crates/bmxt-core/`）。TypeScript はホスト Effect・content script・React UI と薄いホスト（`shared/lib/features/bmxt-core/` の `runDispatch` / `ensureBmxtCore`、`apply-ui-action`）に徹します（**`.cursorrules`** と **[`hosts/README.md`](../../hosts/README.md)** も参照）。**ターミナルセッション**（tmux 風・1 つ表示・複数バックグラウンド）は 1 つの BMXt ウィンドウ内で共有 — **[`session`](commands/session.md#session-ja)** 参照。リストピッカーは同一ペイン内でターミナルの右に **横並び列** として開きます（**[ピッカー UI](commands/picker-and-tabs.md#picker-ui-ja)**）。

**コマンドラインの約束事**（第一・第二コマンド、Tab 補完、第二必須時の Enter 挙動）は **[コマンドラインのトークン仕様](commands.md#command-line-token-model-ja)** にまとめています。

**ツールチェーン（0.6.9 以降）:** 拡張シェルは **[WXT](https://wxt.dev/)** と **[pnpm](https://pnpm.io/)** のみでビルドします。**`npm`** / **`npm ci`** / **`npx`** / **`package-lock.json`** は**使わない** — lockfile は **`pnpm-lock.yaml`**。ホスト manifest は **`hosts/*/wxt.config.ts`**（WXT **`root`** = **`shared/`**）。エントリは **`shared/entrypoints/`**、静的アセットは **`shared/public/`**、出力は **`.output/`**（Chrome 本番: **`.output/chrome-mv3`**、Firefox: **`.output/firefox-mv3`**）。**0.8.0** 以降は TypeScript **6.x**、コマンド解釈は同梱の **Rust → WASM** コア（**`shared/crates/bmxt-core/`**）で実行します。

| 旧（Plasmo / npm） | 現行（WXT / pnpm） |
|--------------------|--------------------|
| **`tabs/bmxt.tsx`** | **`shared/entrypoints/bmxt/main.tsx`**（+ **`index.html`** → **`bmxt.html`**） |
| **`background.ts`**（リポジトリ直下） | **`shared/entrypoints/background/index.ts`** |
| **`contents/bmxt-nav-overlay.ts`** | **`shared/entrypoints/bmxt-nav-overlay.content/index.ts`** |
| **`locales/`** | **`shared/public/_locales/`** |
| **`build/chrome-mv3`** | **`.output/chrome-mv3`** |
| **`build/firefox-mv3`** | **`.output/firefox-mv3`** |
| manifest を **`package.json`** に記述 | **`hosts/chrome/wxt.config.ts`** / **`hosts/firefox/wxt.config.ts`**（**`version`** は root **`package.json`** のまま） |
| **`npm ci`** / **`package-lock.json`** | **`pnpm install --frozen-lockfile`** / **`pnpm-lock.yaml`** |

<a id="key-specs-ja"></a>

## 主要仕様

- **UI**: タブバーなしの独立 popup ウィンドウで動く拡張ページ（WXT の unlisted page **`shared/entrypoints/bmxt`**、`chrome.windows.create({ type: "popup" })`）。実装の本体は **`shared/lib/features/bmxt-window/`**（`BmxtTerminal`）で、**`shared/entrypoints/bmxt/main.tsx`** はそれをマウントする薄いエントリです。
- **入力**: プロンプト行は **透明な `textarea` + 下層ミラー** で描画。日本語 IME（変換・確定）に対応。**キーボード中心**でコマンド・ピッカー・nav を操作しつつ、ログ・プロンプトミラー・ピッカー一覧・ヒント・バージョンアップブロックなどは **マウスで範囲選択・コピー**可能（**`bmxt-ui.css`** の `user-select: text`）。タブピッカーでは `/` 絞り込み中も **フィルタ入力にフォーカスが残り**、一覧が入力フォーカスを奪わない。プロンプト候補メニューはキーボードで閉じる（**Esc** / 先頭で **↑**）。BMXt は **デスクトップ向け**拡張であり、スマホ版ブラウザは非対応。
- **状態**: **ターミナルセッションのログ**（`logsById`、`order`、`activeId`、`namesById`）、**開いているピッカー列**、**ペインフォーカス**は **BMXt UI ページ**（React）が BMXt ウィンドウ存続中の正本 — **[ターミナルセッション状態（UI が正本）](commands/lifecycle.md#terminal-session-state-ja)** 参照。**プロンプトのコマンド履歴**は **`chrome.storage.local`**（`bmxt_cmd_history`、上限 **300** 件）。**UI 設定**・**page-active** 等は別の **`chrome.storage.local`** キー（**`shared/lib/features/extension-storage/keys.ts`**）。
- **バックグラウンド**: Service Worker（**`shared/entrypoints/background/index.ts`**）がアイコンクリックでウィンドウを開き、コマンド実行・タブ操作を処理します。
- **グローバルショートカット**（Chrome: `chrome://extensions/shortcuts`、Firefox: **about:addons** → ショートカット管理）: **`launch-bmxt`**（Chrome 既定 **Shift+Alt+C**、Firefox は **Alt+Shift+C**）で BMXt を開く／既存ウィンドウを最前面へ。**`reset-bmxt`**（既定 **Shift+Alt+R**）でプロセススコープのセッション状態 **と** コマンド履歴を消去してから BMXt を開く／最前面へ（**[BMXt プロセスのライフサイクル](commands/lifecycle.md#bmxt-process-lifecycle-ja)** 参照）。
- **資源の同一性**: search や一覧のヒットは、事実の **絶対パス**、次に **チャンネル**（`page` / `history` / `bookmark` / `snapshot`）、次に **インスタンス鍵**（`tabId`、`lastVisitTime`、名前と登録日付きの `bookmarkId`、snapshot の `store`+`path`）で識別します。同じ URL でもチャンネルごとに別行です。search 行は **所在**（開いているタブ、履歴、ブックマークの名前と登録日、内部 snapshot、CLI bridge）を示します。**`url`** は URL 操作の参照です。snapshot の絶対パスは `snapshot://store/path` です。**[bmxtRule](architecture.md#bmxt-rule-ja)** と **[`search`](commands/search.md)** を参照。
- **snapshot を開く**: **`snapshot --open-url`** は拡張が元ページを開きます。**`snapshot --open-file`** は同じ PC の BMXt-CLI（feature **`snapshot_file_open`** と **`file_transfer`**）に Markdown を OS の既定アプリで開かせます。CLI が起動していない、未接続、または古いときは、プロンプトがその旨を説明します。**[`snapshot`](commands/snapshot.md)** を参照。
- **snapshot の容量と転送**: snapshot は 1 件あたり約 50 MB までです。拡張機能と CLI の間ではファイルを照合付きで分割して運びます。プロンプトから始めた転送は進捗を表示し、**Ctrl+C** で中断できます。

<a id="permissions-manifest-ja"></a>

### 権限（ホスト `wxt.config.ts` の manifest）


manifest の上書きは **`hosts/chrome/wxt.config.ts`** / **`hosts/firefox/wxt.config.ts`**（**`hosts/create-host-wxt-config.ts`** 経由、WXT がビルド時に **`manifest.json`** にマージします）。Chrome は **`favicon`**、**`tabs`**、**`tabGroups`**、**`storage`**、**`unlimitedStorage`**、**`windows`**、**`scripting`**、**`history`**、**`bookmarks`** を宣言します。Firefox は **`favicon`** を省略し、**`commands.*.global`** も設定しません（未サポート）。**0.8.5 以降:** 必須 **`host_permissions`** に **`https://*/*`** を含め、インストール／更新時に既に開いている **https** タブへ **ページ再読み込みなし** でコンテンツスクリプトを注入できます（**`shared/lib/features/page-scripting/`**）。**todo §11:** 同一 PC 上の BMXt CLI との Family 認証付き接続確立用に **`http://127.0.0.1:17653/*`** · **`http://localhost:17653/*`** も追加（一般 `http://` ページ操作には使わない）。**`bmxt setup`** 用に、静的コンテンツスクリプトを **`http://127.0.0.1:17653/setup*`** / **`http://localhost:17653/setup*`**（トップフレームのみ）で動かします。URL フラグメントの 1 回限りの引き換え券を service worker に渡し、ページ状態の切り替えと 6 桁コードの `textContent` 書き込みだけを行います。door はセットアップの受付中だけこのページを配信します。ページ内操作（**nav**・**`dom`**・**`search -list --page`**・**`snapshot`** の取得・監視・走査・ルール）は **https のみ**。タブを開く・履歴・ブックマーク上の **http://** URL の扱いは従来どおり。特権 SW メッセージ **`RUN_CMD`** / **`NAV_CONTROL`** は拡張 UI（**`bmxt.html`**）からのみ受け付けます（コンテンツスクリプトや他拡張は拒否）。`chrome://extensions` でサイトアクセスを後からオフにした場合は、ページ内コマンドが再有効化の案内を出します。

**データの扱い（プライバシーポリシー・ストア説明と揃えた一文）:** **ターミナルセッションの出力とピッカー UI** は BMXt ウィンドウが開いている間 **拡張 UI ページのメモリ**に保持（Service Worker には載せない）。**コマンド履歴**と **UI 設定**は上限付き **`chrome.storage.local`**（**`lib/features/extension-storage/keys.ts`**）。取得ルールも同じ場所に保存する。**snapshot** と監視登録は拡張機能の IndexedDB（`bmxt_snapshots`）に保存する。設定と snapshot は任意で外部フォルダ・Obsidian Vault・CLI bridge（`~/.config/bmxt/bridge/`）に写しを置ける。`setting -log-export` は利用者が実行したときだけウィンドウのログを保存する。**`bmxt_terminal_sessions_v1`** 等の旧プロセスキーは **終了時の掃除**で削除されうるが、**実行中のログ正本ではない**。拡張ページ・SW から **`fetch()`** で任意の第三者 HTTPS に取りに行く設計にはしておらず、**`pnpm run check:no-fetch`**（allowlist: **`shared/lib/features/sync/handshake/localhost/`** のみ）で CI からも固定し、manifest の **CSP** は補助線です（ストア配信・ブラウザ更新は別）。

**`content_security_policy.extension_pages`** では **`default-src 'self'`**、**`script-src 'self' 'wasm-unsafe-eval'`**（WASM コンパイル）、**`connect-src 'self' http://127.0.0.1:17653 http://localhost:17653`**、**`object-src 'self'`**、**`style-src 'self'`**、**`img-src 'self' data: blob:`**、**`font-src 'self' data:`**、**`worker-src 'self'`** を宣言しています。拡張 UI の動的レイアウトは外部 CSS と Constructable Stylesheet で行い、`'unsafe-inline'` は使いません。正確な文字列は **`hosts/manifest-base.ts`** / **`hosts/chrome/wxt.config.ts`** / **`hosts/firefox/wxt.config.ts`** を参照してください。

<a id="reproducible-builds-ja"></a>

### 再現可能なビルド


公式リリースは Git のタグで指します（`git tag`）。ストア提出物をソースから再現するには、そのタグを checkout し、**`pnpm install --frozen-lockfile`**（**`pnpm-lock.yaml`** 固定。CI や厳密な再現では **`pnpm install`** を使わない）のあと **`pnpm run codegen`** と **`pnpm run build`**（または **`pnpm run package`**）を実行し、依存ツリーと codegen 経路を揃えます。lockfile 方針・監査・メンテ手順は **[pnpm 依存関係とセキュリティ](#pnpm-dependencies-ja)** を参照。

<a id="pnpm-dependencies-ja"></a>

### pnpm 依存関係とセキュリティ


本リポジトリは **pnpm のみ**（**`package.json`** → **`packageManager`**、lockfile **`pnpm-lock.yaml`**）。**`npm install`** / **`npm run`** / **`npx`** および **`package-lock.json`** の生成は**禁止**。CI と README の手順も **pnpm** のみです。

**直接依存**（**`package.json`**）は **`react@18.2.0`**、**`react-dom@18.2.0`** です。**WXT**（`wxt`、`@wxt-dev/module-react`）等は **devDependencies**。その他は **間接依存**（Vite ツールチェーン等）です。

**再現性のあるインストール**

| コマンド | 用途 |
|---------|------|
| **`pnpm install --frozen-lockfile`** | **通常はこちら**（clone 後・CI・リリースビルド前）。**`pnpm-lock.yaml`** どおりのツリーのみ入る。 |
| **`pnpm install`** | **`package.json`** を意図的に変えるとき（devDependency・直接依存の版上げなど）のみ。更新した lockfile をコミットする。 |

**Lockfile 方針** — **`package.json` → `pnpm.overrides`** は少数の exact 固定（`shell-quote`、`vite`、`@vitejs/plugin-react`）に限る。推移依存の版は **`pnpm-lock.yaml`** に exact + integrity で固定する。プロジェクト **`.npmrc`** は **`save-exact=true`** のみコミット（registry トークンは含めない）。直接依存を足すときは **`pnpm add`** で **`package.json`** に **`^` なしで版を明示する。

lockfile 更新を pull したあとの推奨手順:

```bash
rm -rf node_modules
pnpm install --frozen-lockfile
pnpm run build
```

**Node.js 版** — **`.nvmrc` は 24（LTS）**。**`package.json` → `engines.node`** は **`>=24`**（推奨ではなく契約）。**`@types/node`** は exact で固定している（現在 **26.6.12**）。**`packageManager`** で pnpm 版を固定する。初回 clone 時は **`corepack enable`** を一度実行する。

**CI**（**.github/workflows/ci.yml`**）は **`ubuntu-26.04`** 上で、**`rust-toolchain.toml`**・**`.nvmrc`**・**`scripts/ci-env.json`** の固定値を使う。**`pnpm install --frozen-lockfile`**、**`pnpm exec wxt prepare`**、**`pnpm audit --audit-level=critical`**、続けて **`pnpm run verify`** を実行する。PR では **`.github/workflows/dependency-review.yml`**（`dependency-review-action`、**critical** のみ fail）を、Dependency graph の compare API が使えるときだけ動かす（graph 有効な公開リポジトリ、または GitHub Code Security 付き private）。使えないときはスキップ記録し、critical ゲートは **`pnpm audit`** が担う。**`pnpm audit fix --force`** は **使わない**。

**依存の更新** — **`.github/dependabot.yml`** が **npm** と **github-actions** の週次 PR を開く。**minor/patch はグループ化**して一括 PR（**major は個別**）。version update には **cooldown** で新しすぎる版を遅らせる。場当たりの版上げより、その PR をレビューして取り込む。商用 SCA（Snyk / Socket / Mend 等）は **導入しない**。サプライチェーンの基線は lockfile 規律 + GitHub ネイティブのレビュー。

**残る audit（high / moderate）** — WXT のビルド専用ツールチェーンに **high** が残ることがある。いずれも **拡張機能バンドルには同梱されない**。CI は **critical** のみで fail する。**`pnpm audit fix --force`** は安易に使わない。

**ローカル検証（CI と同一）:** 開発マシンでは **`pnpm run verify --gh`**（必要なら固定 Node **24.24.0** を入れ、続けて GitHub Actions の install / `wxt prepare` / audit 以降と同じゲート）。GitHub CI はその Node を既に使うので **`pnpm run verify`** を実行する。どちらも最初に固定ツールチェーンと空いている door を確認する（`pnpm run check:verify-env`）。

**依存関係を変更したら** **`pnpm install --frozen-lockfile`** → **`pnpm run build`** → **`pnpm test`** → **`pnpm audit --audit-level=critical`** を実行し、**`package.json`** と **`pnpm-lock.yaml`** を **セットでコミット**する（直接依存は exact のみ。**`^`** / **`~`** は付けない）。

