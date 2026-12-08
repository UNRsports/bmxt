# BMXt（日本語）

> 英語版: **[README.md](README.md)**。
>
> 詳細仕様: [`docs/ja/`](docs/ja/)。公開ウェルカム／プライバシー: [`site/`](site/)（GitHub Pages）。

## 謝辞

BMXt は、世界中の人々が作り上げたコミュニティとツールのお陰で成り立っています。\
様々なライブラリを使わせていただいていることに心から感謝します。


## はじめに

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


**[Chrome ウェブストア](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**

**[Firefox Browser ADD-ONS](https://addons.mozilla.org/ja/firefox/addon/bmxt/)** 

**名称** — **BMXt — Browser Manipulator X Terminal (Chrome & Firefox MCP / CLI Controller)** をもじった **BMXt**：

- **X**
  - **UX** の改善
  - さまざまな人がクロスオーバーに扱える願い
  - コマンドの組み合わせによる倍々的拡張・無限性
- **t**
  - **T**erminal の頭文字
  - ユーザーのブラウザにプラスされる拡張機能、という意味を **t** に込める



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
