# BMXt（日本語）

> 英語版: **[README.md](README.md)**。
>
> 詳細仕様: [`docs/ja/`](docs/ja/)。公開ウェルカム／プライバシー: [`site/`](site/)（GitHub Pages）。

## 謝辞

BMXt は、現代の拡張開発を可能にしてきたコミュニティとツールの上に立っており、様々なライブラリを使わせていただいていることに感謝しています。


## はじめに

**BMXt** は、複数のブラウザを束ねて操作するための「統合操作環境」です。
これを作ったのは、マウスとキーボード・ショートカットを中心とした操作の他に、もっと自由な方法で「ブラウザを通した情報の閲覧と管理」の方法を提案したかったためです。

>今まで開いたタブや、その履歴から目的の情報に最短でたどり着くには？
>用途毎に複数のブラウザを併用していて、全体を見渡したい時には？
>ブラウザを使った情報収集を、自然言語を使って自分のPC内だけで効率的に自動化したい場合は？

プロンプトとログという**ターミナル風**の見た目を持ちますが、古典的なターミナルエミュレータそのものというより、**ブラウザ全体を操るためのコマンドライン・ツール**として幅広いイメージをもって設計しているものであり、楽な姿勢で手をキーボードに置いたまま、タブやウィンドウはもちろん、履歴やページ内容まで、ブラウジング中に出会う様々な情報を効率よく管理・操作することを目指しています。

さらに、「BMXt専用のコマンド処理が組み込まれた拡張機能」と「拡張機能をPCローカルから補助するCLIバイナリ」をセットで設計・配布しているので、人間が操作することはもちろん、シェルスクリプトによる自動化や、標準で組み込まれたWebRTC通信とMCP規格を使い、不特定多数のブラウザをLLMにより横断操作することまで可能です。

いまはまだ道を作り始めたばかりですが、下記の各種ブラウザのウェブストアから簡単にインストールすることができます。
使い始めるために、アカウント登録も必要ありません。

ユーザーひとりひとりが自分に合った「情報の使いやすさ」の実現により、人間に寄り添う道具として作り続けていきたいと考えています。

**[Chrome ウェブストア](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**

**[Firefox Browser ADD-ONS](https://addons.mozilla.org/ja/firefox/addon/bmxt/)** 

**名称** — **Browser Manipulator X Terminal** をもじった **BMXt**：

- **X**
  - **UX** の改善
  - さまざまな人がクロスオーバーに扱える願い
  - コマンドの組み合わせによる倍々的拡張・無限性
- **t**
  - **T**erminal の頭文字
  - ユーザーのブラウザにプラスされる拡張機能、という意味を **t** に込める


ぜひ動作デモのビデオもご覧になってください。

## 📺 デモ動画



👇️マウスを使わなくても、ブラウザを操作することができます。BMXt ならではの補助機能を使いながら快適なキーボード・オペレーションを体験してください。

[![BMXt 概要（1）](https://img.youtube.com/vi/GP_JY038InM/hqdefault.jpg)](https://www.youtube.com/watch?v=GP_JY038InM)



👇️さまざまなブラウザがあっても、あなたのコンピュータ内では自由にすべての情報が一箇所でコントロール可能です。

[![BMXt 概要（2）](https://img.youtube.com/vi/B5LJTm9GWaM/hqdefault.jpg)](https://www.youtube.com/watch?v=B5LJTm9GWaM)



👇️BMXtはMCPプロトコル対応でLLMフレンドリー。Chromium系 / Firefox ブラウザ間を横断して自然言語で操作を依頼できます。

[![MCP による Chrome / Firefox 同時操作](https://img.youtube.com/vi/P-4FtQehh2s/hqdefault.jpg)](https://www.youtube.com/watch?v=P-4FtQehh2s)



## クイックスタート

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
| [ビルドとストア](docs/ja/build-and-store.md) | 本番ビルド、ストア申請、ライセンス                                              |
| [`site/`](site/)                      | GitHub Pages: プライバシー（`index.html`）、ウェルカム（`welcome.html`）       |

パッケージ局所: [`tests/README.md`](tests/README.md)、[`hosts/README.md`](hosts/README.md)、[`hosts/cli/README.md`](hosts/cli/README.md)。

英語ドキュメント: [`docs/`](docs/)。

## ライセンス

このプロジェクトは [Apache License 2.0](./LICENSE) の下で公開しています。
