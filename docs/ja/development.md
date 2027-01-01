# 開発

<a id="development-ja"></a>

## 開発


依存関係のインストール後、開発ビルドを起動します（手順の全体像は **Development startup** / **開発時の起動** を参照）。

```bash
pnpm install --frozen-lockfile        # pnpm-lock.yaml があるときはこちら
pnpm run dev   
```

`pnpm run dev` は **`wxt`**（ウォッチ付き開発ビルド）で、**`.output/chrome-mv3-dev`** を更新します。作業中はターミナル上のプロセスを止めずに置いておきます。

**`shared/manifest/bmxt-codegen.json`**・**`bmxt-sync-wire.json`**・**`bmxt-snapshot.json`** を編集したときは、拡張を再読み込みする前に **`pnpm run codegen`** を実行し、生成された TypeScript と Rust を揃えてください。

<a id="development-startup-ja"></a>

### 開発時の起動

1. **依存関係（JS）:** 初回は **`corepack enable`** のあと、リポジトリ直下で **`pnpm install --frozen-lockfile`**（**`pnpm-lock.yaml`** があるときはこちらを優先）。依存を更新して lockfile を書き換えるときだけ **`pnpm install`**。**postinstall** で **`wxt prepare -c hosts/chrome/wxt.config.ts`** を実行（**`shared/.wxt/types/`** を生成）。**[pnpm 依存関係とセキュリティ](overview.md#pnpm-dependencies-ja)** を参照。
2. **Rust ツールチェーン（コマンドコア）:** **`rust-toolchain.toml`** が **rustc 1.101.0** と `rustfmt`・`clippy`・`wasm32-unknown-unknown` を固定する。リポジトリ内で最初に `cargo` / `rustc` を呼ぶと `rustup` がその版を入れる。続けて **`bash scripts/install-wasm-pack.sh`**（wasm-pack **0.15.2** 固定；CI も同じ）。ローカル確認（任意）: **`cargo test -p bmxt-core`**。
3. **Codegen（必要なとき）:** **`shared/manifest/bmxt-codegen.json`**・**`bmxt-sync-wire.json`**・**`bmxt-snapshot.json`** を編集したときは、**`pnpm run codegen`** で TS と Rust の生成物をマニフェストに揃える。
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

<a id="testing-how-to-run-ja"></a>

#### 実行方法

テストの実行方法は 2 通りです。

1. **[各テストを独立して実行する](#testing-individual-ja)** — 作業中に、検査やスイートを 1 つずつ実行する。
2. **[全テストを実行する](#testing-full-ja)** — コミット・公開の前に全体ゲートを通し、ローカル専用の詳しい検査も行う。

**前提（初回のみ）:** `pnpm install --frozen-lockfile`、`rust-toolchain.toml` の固定 Rust、`bash scripts/install-wasm-pack.sh`、`bash scripts/install-e2e-firefox.sh`（[開発時の起動](#development-startup-ja)を参照）。手元で GitHub と同じ検証をするときは **`pnpm run verify --gh`** を使います。必要なら Node **24.24.0** を `~/.cache/bmxt/node/` に入れ、そのバイナリを PATH の先頭に置きます。素の **`pnpm run verify`** は、その Node が既に選ばれていること（GitHub CI、または同じ版のシェル）を前提にします。シェルが `CARGO_TARGET_DIR` を設定している場合、Cargo と door e2e はその場所の `bmxt` バイナリを使います。`target/` を使うときは解除してください。

<a id="testing-individual-ja"></a>

##### 1) 各テストを独立して実行する

下のコマンドはどれも単独で実行できます。変更した内容に合う群を実行してください。特に断りがない限り、どれも[全テストの実行](#testing-full-ja)に含まれます。

**A. 静的検査**（数秒。ビルド不要）

| コマンド | 確かめること |
|----------|--------------|
| `pnpm run verify:manifest` | `bmxt-codegen.json` の `commands` が Rust の `cmd/*.rs` と `registry_table.rs` に一致する |
| `pnpm run check:no-fetch` | 拡張のページと Service Worker が任意の URL へ `fetch()` しない |
| `pnpm run check:generated` | 生成ファイルが `pnpm run codegen` の結果と一致する（manifest を編集したら先に `codegen`） |
| `pnpm run check:cli-command-io` | CLI のコマンド結果の経路で `println!` / `eprintln!` を直接使わない |
| `pnpm run check:security-host-blind` · `check:sync-host-blind` · `check:dispatch-host-blind` | TS ホストがセキュリティ・同期・コマンド実行の意味を自分で決めない |
| `pnpm run check:wire-destructive` | 破壊的な wire 操作は、利用者が明示したときだけ送る（BMXT-WIRE §9.1） |
| `pnpm run check:e2e-dom-reads` | e2e が DOM の文字・属性を `tests/e2e/helpers/dom-read.ts` 経由で読む |
| `pnpm run check:command-surface` | マニフェストのコマンド、サブコマンド、効果が、unit · property · e2e · Rust のテストか `scripts/fixtures/dispatch/effects.json` のいずれかに書かれている |
| `pnpm run verify:host-blind` | TS ホストがコマンド名で分岐しない（`verify` には**含まない**） |
| `pnpm exec tsc --noEmit` | TypeScript の型（WASM の glue のため、一度 `pnpm run build:wasm` が必要） |

**B. Rust**

| コマンド | 実行するもの |
|----------|--------------|
| `cargo fmt --all --check` | 整形（`cargo fmt --all` で直る） |
| `cargo clippy --workspace --all-targets -- -D warnings` | 静的解析。警告が 1 つでもあれば失敗 |
| `cargo test -p <crate>` | 1 つの crate。例: `cargo test -p bmxt-gate`。CLI の door 単体テストは一時ポートの偽 door を使い、`:17653` は使わない |
| `cargo test -p <crate> <filter>` | 名前に `<filter>` を含むテストだけ。例: `cargo test -p bmxt-gate --lib summary` |
| `cargo test -p bmxt-sync-wire --test conformance` | 統合テストのファイル 1 つ |
| `pnpm run fuzz:smoke` | fuzz の検査関数を、種と決まった変異で実行（stable） |

テストを持つ crate は `scripts/verify.mjs` の `RUST_TEST_PACKAGES` に並んでいます。

**C. JS/TS の単体テストとプロパティテスト**（ブラウザ不要）

| コマンド | 実行するもの |
|----------|--------------|
| `pnpm test` | `tests/unit/` と `tests/property/` の全ファイル |
| `node --experimental-strip-types --test <file>` | ファイル 1 つ。例: `tests/property/injected-utf8-parity.property.test.ts` |
| `node --experimental-strip-types --test --test-name-pattern "<text>" <file>` | 名前が `<text>` に合うテストだけ |
| `pnpm run build:wasm` | WASM コアをビルドし、TS↔WASM 境界テスト 12 件も実行 |

**D. ブラウザ e2e**（ヘッドレス。先にビルド）

| コマンド | 実行するもの |
|----------|--------------|
| `pnpm run build:chrome` → `pnpm run test:e2e:chrome` | 共通の e2e スイート全部を Chrome で |
| `pnpm run build:firefox` → `pnpm run test:e2e:firefox` | 固定した Firefox **162.0** で共通の e2e スイート全部 |
| `BMXT_E2E_BROWSER=chrome node --experimental-strip-types --test-timeout=180000 --test-concurrency=1 --test tests/e2e/<name>.test.ts` | Chrome の e2e ファイル 1 つ。Firefox では先頭に `bash scripts/with-e2e-firefox.sh` を付け、`BMXT_E2E_BROWSER=firefox` にする |

**E. door e2e**（`127.0.0.1:17653` で本物の `bmxt daemon` を動かす）

準備（一度だけ）: 自分の常駐を止めます（`bmxt daemon -close`、または door を持っている REPL で `quit`）。続いて `pnpm run build:chrome` と `cargo build -p bmxt-cli` を実行します。スイートには、作ったばかりのバイナリを `BMXT_E2E_BMXT_BIN=target/debug/bmxt`（または `$CARGO_TARGET_DIR/debug/bmxt`）で渡します。

| コマンド | 実行するもの |
|----------|--------------|
| `pnpm run test:e2e:bridge-relay` | バックグラウンドの CLI bridge 処理がプロンプト窓の接続を通る（Chrome → Firefox。両方のビルドが必要）。64 KiB を超える転送と中断も確かめる |
| `pnpm run test:e2e:family-mesh` | Chrome プロファイル 2 つ + daemon で Family の網（A↔B） |
| `pnpm run test:e2e:picker-peer` | Family の網 + picker のピア行 |
| `pnpm run test:e2e:cli-setup` | `bmxt setup`: 引き換え → 6 桁コード → 参加 → 設定送信 |
| `pnpm run test:e2e:security-hold` | BMXt-gate の保留: 拒否 / 確認コード付きの承認 |
| `BMXT_E2E_CLI_PTY_DOOR=1 cargo test -p bmxt-cli --test pty_password` | 端末でのパスワード入力（daemon への鍵の受け渡しを含む。変数なしでは door 不要の場合だけ） |

**F. 詳しい検査**（ローカル専用。`verify` と CI には**含まない**）

| コマンド | 実行するもの | 必要なもの |
|----------|--------------|------------|
| `pnpm run tla` | `docs/spec/tla/` の全モデルを TLC で検査 | Java 11 以上 |
| `pnpm run kani` | Kani の証明（重い証明は省く） | `cargo install --locked kani-verifier && cargo kani setup` |
| `pnpm run kani -- --heavy` | 重い証明 `date_parts_never_overflow_for_any_millisecond`（約 35 分）を含む全証明 | 同上 |
| `pnpm run fuzz -- --list` · `pnpm run fuzz -- <target> --time 300` | 1 ターゲットのカバレッジ誘導 fuzz | nightly・cargo-fuzz・C++ コンパイラ（`pnpm run fuzz -- --check`） |
| `pnpm run coverage` · `pnpm run coverage -- ts` · `pnpm run coverage -- rust` · `pnpm run coverage -- e2e` | TS の unit / property テストと Rust のテストのコードカバレッジ。`e2e` は Chrome をソースマップ付きで作り直し、Chrome e2e 中の precise coverage を `.ts` の行へ戻し、unit の結果と合算する。Firefox と `.tsx` は測らない。出力は `coverage/` | `pnpm run build:wasm`。Rust は `rustup component add llvm-tools-preview && cargo install --locked cargo-llvm-cov`。`e2e` は Chrome の e2e 環境も必要 |

**変更内容ごとに実行するもの**

| 変更した内容 | 最低限実行するもの |
|--------------|--------------------|
| TS だけ | `pnpm exec tsc --noEmit` · `pnpm test` |
| Rust の crate | `cargo fmt --all --check` · `cargo clippy …` · `cargo test -p <crate>` |
| manifest（`shared/manifest/*.json`） | `pnpm run codegen` · `pnpm run check:generated` · `pnpm run verify:manifest` · `pnpm run check:command-surface` · 触った部分の Rust と TS のテスト |
| wire（`bmxt-sync-wire.json`・fixture） | 上記 + `cargo test -p bmxt-sync-wire` · `node --experimental-strip-types --test tests/unit/features/sync/wire-conformance.test.ts` · 受信側の規則を変えたら `pnpm run tla` |
| snapshot 形式（`bmxt-snapshot.json`・fixture） | マニフェストの検査 + `cargo test -p bmxt-core --test snapshot_conformance` · `node --experimental-strip-types --test tests/unit/features/snapshot/snapshot-conformance.test.ts` |
| ファイル転送（`file-transfer/`・`file_transfer.rs`） | `cargo test -p bmxt-core file_transfer` · `cargo test -p bmxt-cli file_transfer` · `node --experimental-strip-types --test tests/unit/features/file-transfer/file-transfer.test.ts` · `pnpm run test:e2e:bridge-relay` |
| UI・picker・content script | `pnpm run build:chrome` → `pnpm run test:e2e:chrome`（Firefox も） |
| Family・door・CLI の hub | door e2e（E） |

<a id="testing-full-ja"></a>

##### 2) 全テストを実行する

**手順 1 — 全体ゲート（CI と同じ）:**

```bash
pnpm run verify --gh
```

ログインシェルの Node が **24.24.0** でないマシンでは `--gh` を付けます。GitHub CI はその Node を既に使うので、workflow はこれまでどおり `pnpm run verify` です。

最初の失敗で止まります。実行する順番は次のとおりです。

1. 環境の固定: `--gh` のときは必要なら固定 Node と wasm-pack を入れ、続けて固定版 Firefox を入れ、`check:verify-env`（rustc **1.101.0**、Node **24.24.0**、pnpm **9.15.4**、wasm-pack **0.15.2**、Firefox **162.0**、door `127.0.0.1:17653` が空いていること）
2. 静的検査: `verify:manifest` → `check:no-fetch` → `check:generated` → `check:cli-command-io` → `check:security-host-blind` → `check:sync-host-blind` → `check:dispatch-host-blind` → `check:wire-destructive` → `check:e2e-dom-reads` → `check:command-surface`
3. Rust: `cargo fmt --all --check` → `cargo clippy --workspace --all-targets -- -D warnings` → `RUST_TEST_PACKAGES` の全 crate の `cargo test` → `fuzz:smoke`
4. TS: `build:wasm`（WASM 境界テストを含む）→ `tsc --noEmit` → `pnpm test`
5. Chrome: `build:chrome` → `test:e2e:chrome`（Chrome for Testing **141.0.7390.78**）
6. door e2e: `cargo build -p bmxt-cli` → `pty_password`（door の場合）→ `bridge-relay` → `family-mesh` → `picker-peer` → `cli-setup` → `security-hold`
7. Firefox: `build:firefox` → `test:e2e:firefox` → Firefox の `bridge-relay`

固定値は `scripts/ci-env.json`・`rust-toolchain.toml`・`.nvmrc` にあります。GitHub CI は `ubuntu-26.04` と同じ固定値を使います。door e2e を実行できるよう、始める前に自分の常駐 `bmxt` を止めてください。door が使用中なら、手元でも CI でも verify は失敗します。成功すると **`verify: ok`** で終わります。

**手順 2 — 詳しい検査（ローカル専用）:**

```bash
pnpm run tla
pnpm run kani
pnpm run kani -- --heavy   # 任意。約 35 分
pnpm run fuzz -- all --time 300   # 任意。ターゲットごとに 5 分
pnpm run coverage          # 任意。テストが実行していないコードを探す
pnpm run coverage -- e2e   # 任意。Chrome の e2e の実行結果を足す。Firefox は起動しない
```

**結果の読み方**

| 実行 | 成功の見え方 | 失敗ではないもの |
|------|--------------|------------------|
| `verify` / `verify --gh` | 最後の行が `verify: ok` | — |
| `check:verify-env` | `verify-env: ok …` | — |
| `tla` | `all N model(s) matched the expected outcome` | `… violated as documented`: `docs/spec/tla/README.md` に書いた反例を、わざと出すモデル |
| `kani` | 各検査関数で `VERIFICATION:- SUCCESSFUL`、最後に `all N proof(s) passed` | `aborting path on assume(false)` や `Check N: …` の行は、Kani がたどった経路と検査項目の記録 |
| `fuzz` | `fuzz/logs/latest/summary.txt` が `overall: OK` | — |
| `coverage` | 最後の行が `[coverage] ok — …`。詳細は `coverage/summary.txt` | Rust の `branches n/a`: 分岐カバレッジには nightly が必要 |

**失敗したとき:** 直したら、その段階だけを[独立した実行](#testing-individual-ja)で流し直し、そのあと `pnpm run verify` をもう一度実行します。Rust の失敗を最初の crate で止めずに全部見たいときは、`RUST_TEST_PACKAGES` の crate を指定して `cargo test -p … --no-fail-fast` を使います。

テストの構成と追加の方法: **[`tests/README.md`](../../tests/README.md)**。

**TS ユニットの追加:** **`tests/unit/features/<lib と同じパス>/<name>.test.ts`** に置き、本番コードは **`lib/features/...`** から **`.ts` 付き**で import する。`lib/` 隣へのコロケートはしない。

<a id="testing-e2e-coverage-ja"></a>

#### E2E がカバーすること

**`tests/e2e/`** の共有仕様を Chrome / Firefox の両方で実行します（command smoke、`command-matrix.ts`、prompt integrity、CJK キャレット、picker、パスワード金庫、snapshot（`snapshot-collect`・`snapshot-rule`・`snapshot-watch-presence`））。ライフサイクルと環境変数は **[`tests/README.md`](../../tests/README.md)**。ブラウザを使わない Effect の golden 契約は **[`scripts/fixtures/dispatch/`](../../scripts/fixtures/dispatch/)**（**[`README`](../../scripts/fixtures/dispatch/README.md)**）。

<a id="project-layout-ja"></a>

### プロジェクト構成（WXT）

| パス | 役割 |
|------|------|
| **`shared/entrypoints/background/`** | Service Worker（`index.ts`）— ウィンドウ起動・`runDispatch`・Effect |
| **`shared/entrypoints/bmxt/`** | 拡張 UI ページ → ビルド後 **`bmxt.html`**（`main.tsx` + `index.html`） |
| **`shared/entrypoints/bmxt-nav-overlay.content/`** | https 向けコンテンツスクリプト（nav、snapshot 監視、snapshot ルール選択） |
| **`shared/entrypoints/bmxt-setup.content/`** | door の `/setup` ページ専用の `bmxt setup` 用コンテンツスクリプト |
| **`shared/public/`** | 静的アセット（そのまま同梱）: **`_locales/`**, **`icon.png`**, **`background-services.js`**, **`bmxt_core_bg.wasm`**（**`build:wasm`** で生成） |
| **`shared/crates/bmxt-core/`** | Rust/WASM コマンドコア（parse、レジストリ、cmd `run`、compound/pipe 計画、tabs-picker 計画） |
| **`shared/crates/`**（その他） | `bmxt-gate`、`bmxt-security`、`bmxt-vault`、`bmxt-sync`、`bmxt-sync-wire`、`bmxt-family`、`bmxt-peer-rtc`、`bmxt-ui-settings`、`bmxt-cli-input`、`bmxt-text`、`bmxt-fuzz` |
| **`shared/lib/wasm/bmxt-core/`** | wasm-pack グルー（`bmxt_core.js` + `.wasm`） |
| **`hosts/chrome/`**, **`hosts/firefox/`**, **`hosts/cli/`** | ホスト別 WXT 設定（Firefox AMO キット含む）と端末 Family peer — **[`hosts/README.md`](../../hosts/README.md)** · **[端末 CLI peer](commands/cli.md#terminal-cli-peer-ja)** |
| **`shared/lib/features/`** | 機能モジュール（下表参照） |
| **`tests/`** | JS/TS テストのみ（unit / property / headless WebDriver E2E。**[テスト](#testing-ja)**・**[`tests/README.md`](../../tests/README.md)**）。Rust のテストは **`shared/crates/*`** と **`hosts/cli/`** |
| **`shared/manifest/bmxt-codegen.json`** | コマンドレジストリ + Effect スキーマ（単一ソース。**`pnpm run codegen`**）。テンプレート: **[`shared/manifest/templates/README.md`](../../shared/manifest/templates/README.md)** |
| **`shared/manifest/bmxt-sync-wire.json`**、**`bmxt-snapshot.json`** | Family 通信と snapshot 形式の仕様と fixture フォルダ（**`pnpm run codegen`**） |
| **`scripts/fixtures/dispatch/`** | WASM `run` 向け Effect golden — **[`README`](../../scripts/fixtures/dispatch/README.md)** |
| **`pnpm-lock.yaml`** | lockfile — **`pnpm install --frozen-lockfile`** でインストール |
| **`site/`** | GitHub Pages — プライバシーポリシー（`index.html`）、ウェルカム（`welcome.html`, `welcome-content.json`, `welcome/` 画像） |
| **`docs/`** | プロジェクト文書（コマンド仕様、アーキテクチャ、開発） |
| **`.output/`** | ビルド出力（gitignore）: **`chrome-mv3`** / **`firefox-mv3`**, **`bmxt-<ver>-chrome.zip`** / **`bmxt-<ver>-firefox.zip`**（**`package`** / **`package:chrome`** / **`package:firefox`**） |

**ビルドスクリプト:** **`pnpm run build`** は Chrome と Firefox の**両方**をビルドします（WASM は一度だけ）。単一ターゲットには **`build:chrome`** / **`build:firefox`** を使ってください。**`package`** は両方を zip；**`package:chrome`** / **`package:firefox`** は片方のみ。**`verify`** は **`build:chrome`** → Chrome E2E のあと、**`build:firefox`** → Firefox E2E も実行します。**`postinstall`** は **`wxt prepare -c hosts/chrome/wxt.config.ts`** を実行します。WASM バイナリ上限: **≤ 2048 KiB（2 MiB）**（`scripts/build-wasm.mjs` / `benchmark:launch`）。気づかないうちの肥大化を防ぐプロジェクトの取り決めで、ブラウザやストアの上限ではありません。

<a id="main-sources-ja"></a>

### 主なソース

- `entrypoints/bmxt/` — 拡張ページ（`main.tsx` + `index.html`；`BmxtTerminal` をマウント）
- `entrypoints/background/` — Service Worker
- `entrypoints/bmxt-nav-overlay.content/` — https 向け content script
- `entrypoints/bmxt-setup.content/` — door の `/setup` ページ専用（`bmxt setup`）
- `bmxt-ui.css` — `shared/` 配下のウィンドウ用スタイル
- `wxt.config.ts` — manifest オーバーライド
- `lib/features/bmxt-window/` — BMXt ウィンドウのメイン UI（`bmxt-terminal.tsx`、セッションログ／履歴フックなど）
- `lib/features/cli-setup/` — 拡張側の `bmxt setup`（引き換え、セットアップセッション、設定受信、セットアップ前の退避）
- `lib/features/side-picker/` — 横並びピッカー列の共有 UI（パネルホスト・`PickerListShell`・`usePlainPickerKeyboard`・interaction kernel・ラッパ・**`tree/`**）
- `lib/features/bookmark/` — ブックマーク一覧／ツリーピッカー／送信（`bookmark-picker-wrapper.tsx`、fold、`submitConstructedLine`）
- `lib/features/history/` — 履歴一覧／ツリーピッカー（`history-picker-wrapper.tsx`、月→日→訪問 fold）
- `lib/features/release-notes/release-notes.json` — アプリ内バージョンアップ通知の変更内容（キーは `package.json` の `version` と一致させてメンテ）
- `lib/features/welcome/` — ウェルカムタブ URL 組み立てと更新フック（ホストされた **`site/welcome.html`** を開く；コンテンツは **`site/`** のみ）
- `lib/features/support/` — ウィンドウ内サポートリンク（GitHub リポジトリ / NotebookLM マニュアル；表示名のみ；通常ブラウザタブで開く）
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
- `lib/features/snapshot/` — Markdown snapshot（`snapshot -save`、`-watch`、`-scan`、`-read`、取得ルール、`--open-url` / `--open-file`）、IndexedDB の保存先（`snapshot-db.ts`）と Vault／外部／CLI bridge の写し、**`search -list --snapshot`**
- `lib/features/file-transfer/` — CLI とのファイル分割転送（待ち行列、進捗、中止）。Rust は `crates/bmxt-core/src/file_transfer.rs`、CLI は `hosts/cli/src/file_transfer.rs`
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
- `lib/features/sync/bus/apply-remote-dom-list.ts` / `apply-remote-nav-control.ts` / `apply-remote-probe-capabilities.ts` / `apply-remote-snapshot.ts` — CLI §17 と遠隔 snapshot 向け peer RPC ハンドラ
- `lib/features/command-line/pipe/` — パイプ（`|`）チェーンと閉じた consumer レジストリ
- `lib/features/command-line/compound/` — リスト演算子（`&&` / `||` / `;`）、exit status（`EXIT_*`）、逐次実行
- `lib/features/job/` — スコープ別 **`JobRunner`**、キャンセルハンドル、任意のメモリ内監査ログ（`job-audit-memory`）
- `lib/features/nav/` — Nav オーバーレイ機能パッケージ
- `lib/features/translate/` — 翻訳アシスト（`translate -on` / `-off` / `-setting`、`translation-pair.ts`）
- `lib/features/setting/` — 設定ピッカー（`setting -list`、`appearance.ts`、`settings-export.ts`、`settings-external-storage.ts`、`settings-bundle-layout.ts`、`settings-bridge-storage.ts`、`storage-bridge-client.ts`、`cli-relay.ts`、`log-level.ts`）
- `lib/features/security/` — BMXt-gate のホスト、パスワード金庫、承認待ち、読み取り許可、監査記録、`[sync]` 活動
- `lib/features/prompt-link/` — バックグラウンドから接続を持つプロンプト窓への中継
- `lib/features/prompt-log/` — ログ記録と `setting -log-export`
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
| **👉️GitHub** | `https://github.com/UNRsports/bmxt` |
| **👉️マニュアルサポート（notebookLM）** | NotebookLM（`https://notebook.google.com/notebook/…`） |

EN 表示: **👉️ GitHub** / **👉️ Manual support (NotebookLM)**。**`aboutbmxt`**（GitHub Pages のウェルカム履歴）とは別経路。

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

