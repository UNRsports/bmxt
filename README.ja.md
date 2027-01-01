# BMXt（日本語）

> 英語版: **[README.md](README.md)**。
>
> 詳細仕様: [`docs/ja/`](docs/ja/)。公開ウェルカム／プライバシー: [`site/`](site/)（GitHub Pages）。

## 謝辞

BMXt は、世界中の人々が作り上げたコミュニティとツールのお陰で成り立っています。\
様々なライブラリを使わせていただいていることに心から感謝します。

## 目次

- [📦️BMXtのインストール](#bmxtのインストール)
  - [🌐ブラウザ拡張機能](#ブラウザ拡張機能)
  - [🖥️BMXtCLI（ローカルでのブラウザコントローラー、WebRTCハブと管理）](#bmxtcliローカルでのブラウザコントローラーwebrtcハブと管理)
- [BMXtを使う](#bmxtを使う)
  - [拡張機能](#拡張機能)
  - [CLI](#cli)
    - [初回セットアップ（`bmxt setup`）](#初回セットアップbmxt-setup)
- [開発背景](#開発背景)
- [開発クイックスタート](#開発クイックスタート)
- [ドキュメント](#ドキュメント)
- [ライセンス](#ライセンス)

## 📦️BMXtのインストール

本プロジェクトは「ブラウザ拡張機能」と端末用プログラム「BMXt CLI」から構成されますが、拡張機能だけでも（異なるブラウザ接続を含め）問題なくご使用いただけます。\
LLMでMCPを通したブラウザ操作や、ブラウザ同士の接続を簡単にしたい場合、設定や snapshot の写しをディスクに残す CLI bridge を使いたい場合は CLI の導入をご検討ください。

### 🌐ブラウザ拡張機能

お使いのブラウザの公式ストアからインストールしてください。

Chrome ウェブストア経由の Chromium 系、および Mozilla アドオン経由の Firefox用が用意されています。\
※Safari用については、技術的な制約のため現段階で開発の予定はありません。\
※BMXt はデスクトップ版ブラウザ向けです。スマホ版ブラウザには対応していません（0.97.1 でサポートを終了）。

- **[Chrome ウェブストア](https://chromewebstore.google.com/detail/bmxtdemobrowser-manipulat/ljadfdncbodcdkmhfneeopomipanafil)**
- **[Firefox アドオン](https://addons.mozilla.org/ja/firefox/addon/bmxt/)**

### 🖥️BMXtCLI（ローカルでのブラウザコントローラー、WebRTCハブと管理）

プレビルドは [GitHub Releases](https://github.com/UNRsports/bmxt/releases) の `cli-v*` タグに添付されますので、OS に合ったものを選んでください。\
署名なしのため、SmartScreen の警告が出ることがあります。\
このリポジトリの Releases 由来で、チェックサムが一致する場合にのみ許可してください。

- **Windows（x86_64）**
  1. 最新の `cli-v*` リリースを開き、`bmxt-windows-x86_64.exe` をダウンロードします（同じリリースの `SHA256SUMS.txt` も取得）。→ [GitHub Releases](https://github.com/UNRsports/bmxt/releases)
  2. [Microsoft Visual C++ 再頒布可能パッケージ（x64）](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist) をインストールします。未導入だとコンソールに何も出さず即終了します（終了コード `-1073741515` / DLL 不足）。
  3. ダウンロードがブロックされている場合は PowerShell で解除し、起動を確認します。

     ```powershell
     Unblock-File .\bmxt-windows-x86_64.exe
     .\bmxt-windows-x86_64.exe --help
     ```

  4. 任意: SHA-256 を `SHA256SUMS.txt` と照合します。

     ```powershell
     Get-FileHash .\bmxt-windows-x86_64.exe -Algorithm SHA256
     ```

  5. 引数なしで起動すると対話 REPL が始まります。拡張機能と同じ Family に参加（`sync -setup` / `sync -pair`）すると、ターミナルからブラウザを操作できます。初回は `bmxt setup` でまとめて設定できます（[初回セットアップ](#初回セットアップbmxt-setup)）。

- **macOS**
  - 提供なし\
    ※開発者が Mac を持っておらず動作確認ができないため、ビルド済みバイナリは公開していません。

- **Linux（x86_64）**
  1. 最新の `cli-v*` リリースから `bmxt-linux-x86_64` と `SHA256SUMS.txt` をダウンロードします。→ [GitHub Releases](https://github.com/UNRsports/bmxt/releases)
  2. 実行権限を付け、必要なら PATH 上へ配置してからヘルプを確認します。

     ```bash
     chmod +x bmxt-linux-x86_64
     mv bmxt-linux-x86_64 ~/.local/bin/bmxt
     bmxt --help
     ```

  3. 任意: 初回利用前にチェックサムを検証します。

     ```bash
     sha256sum -c SHA256SUMS.txt --ignore-missing
     ```

  4. `bmxt`（または `bmxt repl`）で対話 peer を起動します。拡張機能と同じ Family に参加するとブラウザと連携できます。初回は `bmxt setup` でまとめて設定できます（[初回セットアップ](#初回セットアップbmxt-setup)）。


## BMXtを使う

### 拡張機能

BMXt のターミナル画面に入力します。\
ターミナル内でtabキーを押下すると「コマンド候補メニュー」がヘルプ付きで表示されますので、入力補助に使えます。

| コマンド | 説明 |
| -------- | ---- |
| `setting -list \| picker` | BMXt を開き、このコマンドで設定 GUI を開きます。language（言語）を選ぶと UI を英語に切り替えられます。 |
| `setting -log-export` | この窓のログ全体を、他の端末から届いた活動も含めてテキストファイルに保存します。 |
| `setting -set log-level <warn\|info\|debug\|trace>` | プロンプトのログに出す、他の端末からの `[sync]` 活動の量を選びます（既定は `info`）。 |
| `setting -storage bridge` | 設定（と snapshot）の写しを、同じ PC の BMXt-CLI が管理するフォルダに残します。Firefox でも使えます。 |
| `tab -list` | 開いているタブを一覧します。 |
| `tab -list \| picker` | 開いているタブを直感的な一覧表示と操作可能な GUI で表示します。 |
| `search -list --history` | 閲覧履歴をテキストとして検索します。 |
| `search -list --bookmark` | 同じプロンプトからブックマークをパターン検索します。 |
| `search -list --snapshot` | 保存済み Markdown snapshot を検索します。同じ URL でも page / history / bookmark / snapshot は別行になり、各行に所在が出ます。 |
| `snapshot --open-url --store <internal\|bridge> --path <path>` | snapshot の元ページを新しいタブで開きます。 |
| `snapshot --open-file --store <internal\|bridge> --path <path>` | 同じ PC の BMXt-CLI に snapshot の Markdown を開かせます。CLI が無い、または古いときは、その旨をプロンプトに出します。 |
| `snapshot -watch [<tabId>]` | タブの絶対 URL を監視し、取得ごとの全文を `snapshots/cache/` へ残して Markdown 1 ファイルへ統合します。cache は検索しません。監視中はタブ title に監視マークを出します。監視が動くのは BMXt の窓が開いている間だけです。 |
| `snapshot -scan [<tabId>] --up\|--down [--max <n>]` | 監視中のタブをスクロールしながら取り込みます。遅延読み込みや仮想化されたページ向けです。 |
| `snapshot -rule-pick [<tabId>]` | ページ上で要素を選んで取得ルールを作ります。`snapshot -save --rule <id>` と `snapshot -watch --rule <id>` でその要素だけを取得します。 |
| `snapshot -read --path <path>` | 保存済みの snapshot を表示します（先頭 2 MB まで）。`snapshot -rule-candidates` と `snapshot -rule-preview` で取得ルールを検討できます。`--device <id>` を付けると、接続中の別のブラウザで snapshot コマンドを実行します。 |

ヒットの同一性は、事実の **絶対パス**、次に **チャンネル**（`page` / `history` / `bookmark` / `snapshot`）、次に **インスタンス鍵**（タブ id、訪問時刻、ブックマーク id と名前・登録日、snapshot の store+path）です。snapshot の絶対パスは `snapshot://store/path` であり、元ページの `https` URL ではありません。search ピッカーでは `[snapshot]` 行の **`→`** で、元ページか snapshot ファイルかを選びます。ファイルを開くには、同じ PC で BMXt-CLI を起動し、同じ Family に参加している必要があります。詳細: [`docs/ja/commands/search.md`](docs/ja/commands/search.md)、[`docs/ja/commands/snapshot.md`](docs/ja/commands/snapshot.md)。

設定と snapshot の正本は常に拡張機能内にあり、外部フォルダ・Obsidian Vault・CLI bridge はその写しです。写しは `setting -reload` で読み戻します。0.97.2 より前に外部フォルダや Vault へ snapshot を保存していた場合は、`setting -reload` を一度実行してください。詳細: [`docs/ja/commands/setting.md`](docs/ja/commands/setting.md)。

snapshot は 1 件あたり約 50 MB まで保存できます。自分で実行した snapshot や設定のコマンドが CLI bridge とファイルをやり取りしている間は、プロンプトが進捗を表示して待ちます。**Ctrl+C** で中断すると送信中のファイルは破棄され、完了済みのファイルと内部の snapshot は残ります。

### CLI

拡張と同じコマンド文法を、端末から使います。\
先に拡張と CLI で同じ Family に参加し、推奨は常駐を 1 本立ててから操作します。

詳細(英語): [`hosts/cli/README.md`](hosts/cli/README.md)\
詳細(日本語): [`docs/ja/commands/cli.md`](docs/ja/commands/cli.md)

#### 初回セットアップ（`bmxt setup`）

> CLI **0.4.0** 以降と拡張機能 **0.96.6** 以降で利用できます。現在の版は CLI **0.4.8** と拡張機能 **0.97.3** です。パスワード保護は CLI 0.4.6 / 拡張機能 0.97.1 で加わりました。新しい snapshot 機能や CLI bridge を使うには、両方を同時に更新してください。

`bmxt setup` は、CLI とブラウザ拡張機能の設定を一度に行う、ハブ／スポーク型の端末ウィザードです。ハブで項目を選んで設定し、ハブに戻る操作を繰り返し、準備ができたら実行します。最初の画面で言語（日本語 / English）を選びます。選んだ言語は CLI の UI 言語として保存され、設定送信でブラウザにも反映されます。あとからハブの「**言語**」項目で変更できます。

対話型 REPL からも起動できます。`bmxt` のプロンプトで `setup`（または `setup --answers <ファイル>`）と入力してください。REPL の接続（attach 中の daemon、または REPL 自身の待ち受け）をそのまま使い、終了するとプロンプトに戻ります。

1. **Family** — CLI が未参加ならここで作成します。
2. **接続ホスト** — daemon が起動していればそれを使い、なければウィザード自身が `127.0.0.1:17653` で待ち受けます。
3. **ブラウザ拡張機能** — `http://127.0.0.1:17653/setup#c=…`（5 分間有効・1 回限り）が表示されるので、BMXt を入れたブラウザで開きます（`o` で既定ブラウザを起動）。ページと端末に同じ 6 桁のコードが出たら、端末で `y` を押して承認します。拡張機能が Family に参加したら、ページのボタンでプロンプト窓を開くと WebRTC で接続されます。
4. **設定送信** — 任意。そのブラウザの UI 設定を CLI 側の設定で**すべて上書き**します（10 分間の受け入れ期間内に 1 回限り）。上書き前の設定は拡張機能内に退避され、BMXt で `setting -restore-setup` を実行すると戻せます。送信に対応していない古い拡張機能には警告を出し、送信を省きます。
5. **任意項目** — ログイン時の daemon 自動起動（変更しない／登録／解除）、Cursor の MCP 設定への追加（既存ファイルはバックアップ）、選択内容の回答ファイル保存。

セットアップページが使えない場合（拡張機能が古い・権限不足など）は、ブラウザ拡張機能の画面で `f` を押すと招待コードで参加できます。BMXt のプロンプトで `sync -pair <コード>` を実行するか、`w` で所有者だけが読める招待ファイルを書き出します。この方法では設定は送信されません。

「**ブラウザを追加**」で、いつでも別のブラウザを Family に参加させられます（2 つ目のブラウザプロファイル、既存の環境への追加など）。ブラウザごとに同じページと 6 桁コードで参加し、承認した直後にそのブラウザへ CLI の設定を送るかを選びます。CLI がすでに Family に参加している場合、ハブはこの項目にカーソルがある状態で開きます。`a` でさらに追加でき、実行後の最終画面でも `a` で追加できます。最初のブラウザへの設定送信がまだの間は、先に「実行」してください（セットアップページの受付は同時に 1 件だけです）。

`bmxt setup --answers <ファイル>` で回答ファイルの選択内容を事前に適用できます（言語画面は省略。ファイルに `locale` があればその言語を適用）。6 桁コードの承認は省略できません。

**互換性のない変更:** Family の envelope は v2 のみです。CLI と拡張機能を両方更新してください。

#### パスワード（必須）

BMXt は Family 鍵を本人だけが知るパスワードで暗号化して保存し、参加・同期・変更の承認の前にパスワードを求めます。すべてのブラウザと CLI で同じパスワードを使ってください。拡張では `password` コマンド（`password -set`・`-unlock`・`-session 5` など）で扱い、入力するのはその質問の間だけプロンプト行に替わって現れる専用のパスワード欄か、CLI が端末で尋ねたときだけです。エージェントには絶対に伝えないでください。ブラウザを再起動すると鍵は再びロック中になり（オープンの間は Family 同期が動きます）、ログイン時に自動起動した daemon は端末で `bmxt daemon -start` を実行するまでロックのままです。保留中の変更を承認するには、パスワードで承認（5 分または 15 分）を開きます。BMXt の窓を閉じると承認は終わります。承認中はプロンプトの記号が `>` から `!!!>` に変わります。他の端末からの要求はすべてブラウザの門番 **BMXt-gate** が判定 · 強制 · 記録し、`sync -audit` で監査記録を確認できます。

CLI や MCP のエージェントからの変更は、既定では一件ずつ承認します。承認するときに、**プロンプト窓を閉じるまで**（または CLI の切断、鍵のロック、取り消しまで）その CLI からの変更を確認なしで許可することもできます。この許可は、その CLI を通って届くすべてに効きます。有効なあいだは窓に赤い枠が出て、端末名の前に `*` が付きます。閉じる操作と削除は、引き続き一件ずつ承認します。要求と判定は `[sync]` の行としてプロンプトのログに記録されます（表示する量は `setting -set log-level` で変更）。詳しくは [sync → 一括許可](docs/ja/commands/sync.md#sync-prompt-session)。

**拡張機能 0.97.1 / CLI 0.4.6 より前の版からの更新:** 平文だった旧 Family は（確認のうえ）破棄し、全端末が新しい `bmxt-inv2.` 招待か `bmxt setup` で参加し直します。必要なら先に `setting -export` で UI 設定を退避してください。パスワードを忘れた場合は復旧できません。詳しくは [sync → パスワード保護](docs/ja/commands/sync.md#sync-password)。

#### コマンド

| コマンド | 説明 |
| -------- | ---- |
| `bmxt setup` | 初回セットアップのウィザード。言語・Family・拡張機能の連携・設定送信・自動起動・Cursor MCP（上記参照）。REPL 内の `setup` でも起動可（`setup help` でマニュアル、Tab で `setup` / `--answers` を補完）。 |
| `sync -setup` / `sync -pair` | 拡張と同じ Family に参加します。 |
| `bmxt daemon -start` | Family 参加後の推奨常駐（door + WebRTC）。確認は `bmxt system -list`、停止は `bmxt daemon -close`。 |
| `bmxt` / `bmxt repl` | 対話 peer。daemon 起動中はコントローラとして attach し、端末からブラウザを操作できます。 |
| `tab -list --peers` | 接続 peer のタブを一覧します（REPL 内。`\| picker` でピッカーも可）。 |
| `snapshot --open-file --store bridge --path <path>` | CLI が管轄する snapshot Markdown を OS の既定アプリで開きます（Linux では `xdg-open`）。拡張の `--open-file` も、同じ PC のこの CLI が実行します。 |
| `snapshot -watch <tabId> --device <id>` | 接続中のブラウザで snapshot コマンド（`-save` · `-watch` · `-unwatch` · `-watch-list` · `-scan` · `-read` · `-rule-pick` 以外の `-rule-*`）を実行します。変更はそのブラウザでの承認を待ちます。`-read` と `-rule-preview` は先頭 2 MB までを表示します。 |
| `nav -scroll --tab <tabId> --up\|--down --device <id>` | 接続中のブラウザのページ領域を、クリックせずにスクロールします。 |
| `bmxt exec -- 'tab -list --peers'` | 非対話ワンショット（スクリプト / LLM）。常駐 door へ `POST /v1/exec` します。 |
| `bmxt mcp` | stdio MCP ファサード。Cursor などから同じ常駐へ接続します。 |



## 開発背景

そろそろ「使うブラウザを選ぶ」のに疲れませんか？\
どれを選んでも、タブの位置やデザインが少し違うだけで「マウスでやショートカット」で右往左往することは変わりません。


>ウェブを見たいだけなので、アカウント登録など外に情報を送りたくありません。\
>今まで開いたタブや、その履歴から目的の情報に最短でたどり着くには？\
>用途毎に複数のブラウザを併用していて、全体を見渡したい時には？\
>タブやブックマークの整理を、自然言語を使って自分のPC内だけで効率的に自動化したい場合は？\


我々は「ソフトウェア」を使っているはずなのに、使い方が固定されて「ソフト」に使えないのです。\
本当は何でも出来るのだから、もっと自分の道具を愛しましょう🕺💕

詳しいことは全部ここのドキュメントに書いてあり、YouTubeにはささやかなムービーも置いています。\
ユーザーひとりひとりが自分に合った「情報の使いやすさ」を実現できるよう、人間に寄り添う道具として作り続けていきたいと考えています。

## 開発クイックスタート

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

`chrome://extensions` でデベロッパーモードを有効にし、`.output/chrome-mv3-dev` を読み込みます。詳細: **[開発](docs/ja/development.md)**。

`pnpm run verify` が CI と同じ全体検査です。`pnpm run check:command-surface`（マニフェストのコマンド、サブコマンド、効果がテストに書かれていること）、`pnpm test`、テストを持つ各 crate の `cargo test` を含みます。`bmxt-core` の `command_surface` と、CLI · security · vault · gate · sync もここで走ります。`pnpm run coverage`、`pnpm run coverage -- e2e`、長い `pnpm run fuzz -- all --time 300` はローカル専用で、`verify` には入りません。CLI の単体テストは一時ポートの偽 door を使い、`127.0.0.1:17653` は bind しません。

## ドキュメント

| 文書                                    | 内容                                                             |
| ------------------------------------- | -------------------------------------------------------------- |
| [概要と主要仕様](docs/ja/overview.md)        | 技術概要、権限、再現ビルド、pnpm                                             |
| [コマンド](docs/ja/commands.md)           | トークン仕様、コマンド一覧、[`docs/ja/commands/`](docs/ja/commands/) 配下の個別仕様 |
| [アーキテクチャ](docs/ja/architecture.md)    | プロンプト意味論、閉じた IR、bmxtRule / bmxtCandidate、ジョブ、コマンド追加            |
| [キーバインド](docs/ja/keybindings.md)      | プロンプトのキーバインド                                                   |
| [BMXT-WIRE/2](docs/ja/spec/bmxt-wire.md) | Family ピア間通信の規範仕様（Chrome / Firefox / CLI）                          |
| [BMXT-SNAPSHOT/1](docs/ja/spec/bmxt-snapshot.md) | snapshot ファイルと watch の規範仕様 |
| [開発](docs/ja/development.md)          | 開発手順、テスト、レイアウト、ソース、リリースノート手順                                   |
| [変更履歴](docs/ja/changelog.md)           | 拡張機能と CLI のバージョン履歴（対応リリース）                                      |
| [changeReport](docs/ja/change-report.md) | 実装俯瞰（バージョン / 時代 / 機能テーマ）と平易な技術解説                          |
| [README.llm.md](README.llm.md)           | LLM / エージェント向け統合ドキュメント（README・仕様・MCP・changeReport を1ファイル化） |
| [ビルドとストア](docs/ja/build-and-store.md) | 本番ビルド、ストア申請、ライセンス                                              |
| [`site/`](site/)                      | GitHub Pages: プライバシー（`index.html`）、ウェルカム（`welcome.html`）       |

パッケージ局所: [`tests/README.md`](tests/README.md)、[`hosts/README.md`](hosts/README.md)、[`hosts/cli/README.md`](hosts/cli/README.md)。

英語ドキュメント: [`docs/`](docs/)。

## ライセンス

このプロジェクトは [Apache License 2.0](./LICENSE) の下で公開しています。
