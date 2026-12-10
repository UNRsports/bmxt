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
- [開発背景](#開発背景)
- [📺 デモ動画](#デモ動画)
- [開発クイックスタート](#開発クイックスタート)
- [ドキュメント](#ドキュメント)
- [ライセンス](#ライセンス)

## 📦️BMXtのインストール

本プロジェクトは「ブラウザ拡張機能」と端末用プログラム「BMXt CLI」から構成されますが、拡張機能だけでも（異なるブラウザ接続を含め）問題なくご使用いただけます。\
LLMでMCPを通したブラウザ操作や、ブラウザ同士の接続を簡単にしたい場合は CLI の導入をご検討ください。

### 🌐ブラウザ拡張機能

お使いのブラウザの公式ストアからインストールしてください。

Chrome ウェブストア経由の Chromium 系、および Mozilla アドオン経由の Firefox用が用意されています。\
※Safari用については、技術的な制約のため現段階で開発の予定はありません。

- **[Chrome ウェブストア](https://chromewebstore.google.com/detail/bmxtdemobrowser-manipulat/ljadfdncbodcdkmhfneeopomipanafil)**
- **[Firefox アドオン](https://addons.mozilla.org/ja/firefox/addon/bmxt/)**

### 🖥️BMXtCLI（ローカルでのブラウザコントローラー、WebRTCハブと管理）

プレビルドは [GitHub Releases](https://github.com/UNRsports/bmxt/releases) の `cli-v*` タグに添付されますので、OS に合ったものを選んでください。\
署名なしのため、SmartScreen / Gatekeeper の警告が出ることがあります。\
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

  5. 引数なしで起動すると対話 REPL が始まります。拡張機能と同じ Family に参加（`sync -setup` / `sync -pair`）すると、ターミナルからブラウザを操作できます。

- **macOS**
  - 近日公開\
    ※開発者自身が現在Macを持っていないため、ビルドを行い知人のマシンでWebRTC接続までは確認しています。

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

  4. `bmxt`（または `bmxt repl`）で対話 peer を起動します。拡張機能と同じ Family に参加するとブラウザと連携できます。


## BMXtを使う

### 拡張機能

BMXt のターミナル画面に入力します。\
ターミナル内でtabキーを押下すると「コマンド候補メニュー」がヘルプ付きで表示されますので、入力補助に使えます。

| コマンド | 説明 |
| -------- | ---- |
| `setting -list \| browse` | BMXt を開き、このコマンドで設定 GUI を開きます。language（言語）を選ぶと UI を英語に切り替えられます。 |
| `tab -list` | 開いているタブを一覧します。 |
| `tab -list \| browse` | 開いているタブを直感的な一覧表示と操作可能な GUI で表示します。 |
| `search -list --history` | 閲覧履歴をテキストとして検索します。 |
| `search -list --bookmark` | 同じプロンプトからブックマークをパターン検索します。 |

### CLI

拡張と同じコマンド文法を、端末から使います。\
先に拡張と CLI で同じ Family に参加し、推奨は常駐を 1 本立ててから操作します。\

詳細(英語): [`hosts/cli/README.md`](hosts/cli/README.md)\
詳細(日本語):[`docs/ja/commands/cli.md`](docs/ja/commands/cli.md)

| コマンド | 説明 |
| -------- | ---- |
| `sync -setup` / `sync -pair` | 拡張と同じ Family に参加します。 |
| `bmxt daemon -start` | Family 参加後の推奨常駐（door + WebRTC）。確認は `bmxt system -list`、停止は `bmxt daemon -close`。 |
| `bmxt` / `bmxt repl` | 対話 peer。daemon 起動中はコントローラとして attach し、端末からブラウザを操作できます。 |
| `tab -list --peers` | 接続 peer のタブを一覧します（REPL 内。`\| browse` でピッカーも可）。 |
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





## 📺 デモ動画



👇️マウスを使わなくても、ブラウザを操作することができます。BMXt ならではの補助機能を使いながら快適なキーボード・オペレーションを体験してください。

[![BMXt 概要（1）](https://img.youtube.com/vi/GP_JY038InM/hqdefault.jpg)](https://www.youtube.com/watch?v=GP_JY038InM)



👇️さまざまなブラウザがあっても、あなたのコンピュータ内では自由にすべての情報が一箇所でコントロール可能です。

[![BMXt 概要（2）](https://img.youtube.com/vi/B5LJTm9GWaM/hqdefault.jpg)](https://www.youtube.com/watch?v=B5LJTm9GWaM)



👇️BMXtはMCPプロトコル対応でLLMフレンドリー。Chromium系 / Firefox ブラウザ間を横断して自然言語で操作を依頼できます。

[![MCP による Chrome / Firefox 同時操作](https://img.youtube.com/vi/P-4FtQehh2s/hqdefault.jpg)](https://www.youtube.com/watch?v=P-4FtQehh2s)



## 開発クイックスタート

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

`chrome://extensions` でデベロッパーモードを有効にし、`.output/chrome-mv3-dev` を読み込みます。詳細: **[開発](docs/ja/development.md)**。

## ドキュメント

| 文書                                    | 内容                                                             |
| ------------------------------------- | -------------------------------------------------------------- |
| [概要と主要仕様](docs/ja/overview.md)        | 技術概要、権限、再現ビルド、pnpm                                             |
| [コマンド](docs/ja/commands.md)           | トークン仕様、コマンド一覧、[`docs/ja/commands/`](docs/ja/commands/) 配下の個別仕様 |
| [アーキテクチャ](docs/ja/architecture.md)    | プロンプト意味論、閉じた IR、bmxtRule / bmxtCandidate、ジョブ、コマンド追加            |
| [キーバインド](docs/ja/keybindings.md)      | プロンプトのキーバインド                                                   |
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
