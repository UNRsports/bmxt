# BMXt（日本語）

> 英語版: **[README.md](README.md)**。
>
> 詳細仕様: **[`docs/ja/`](docs/ja/)**。公開ウェルカム／プライバシー: **[`site/`](site/)**（GitHub Pages）。

## 謝辞

BMXt は、キーボード中心のブラウジングと現代の拡張開発を可能にしてきたコミュニティとツールの上に立っています。

* いまなお比類ないモーダル編集の標準を築いた **Vim/Neovim コミュニティ**、およびキーボード優先の Web 操作を切り拓いた **[Vim](https://www.vim.org/)** や **[Vimium](https://github.com/philc/vimium)** などに深く感謝します。
* 本プロジェクトを支えるオープンソースのエコシステム — **React**、**TypeScript**、**Rust** と **WebAssembly**、**[WXT](https://wxt.dev/)** / **Vite**、そして Web 拡張の開発者コミュニティ — にも特別な謝意を表します。
* 拡張機能の配布の場を提供してくださる **[Chrome ウェブストア](https://chromewebstore.google.com/)**、および同ストアの拡張機能を **Android** 上で直接利用可能にしている **[Vivaldi](https://vivaldi.com/)** にも感謝します。
* 開発者の理想を実装へつなぐ増幅器として **[Cursor](https://cursor.com/)** にも感謝します。

## はじめに

**BMXt** は、ブラウザ上で **キーボード中心の操作** を実現するための UI です。
これを作ったのは、作者自身が既存のどんなブラウザ体験にも満足していないためです。

プロンプトとログという**ターミナル風**の見た目を持ちますが、古典的なターミナルエミュレータそのものというより、**ブラウザ全体を操るためのコマンドライン・ツール**として幅広いイメージをもって設計しているものであり、楽な姿勢で手をキーボードに置いたまま、タブやウィンドウはもちろん、履歴やページ内容まで、ブラウジング中に出会う様々な情報を効率よく管理・操作することを目指しています。

また、エンジニア向けの効率ツールであるとともに、**できるだけ軽い操作負担で確実に操作できる導線**（マウス指向 UI への依存を減らす、キー操作の一貫性、IME との両立など）を重ねていくことを目指しています。

**名称** — **Browser Manipulator X Terminal** をもじった **BMXt**：

- **X**
  - **UX** の改善
  - さまざまな人がクロスオーバーに扱える願い
  - コマンドの組み合わせによる倍々的拡張・無限性
- **t**
  - **T**erminal の頭文字
  - ユーザーのブラウザにプラスされる拡張機能、という意味を **t** に込める

いまはまだ道を作り始めたばかりですが、下記の各種ブラウザのウェブストアから簡単にインストールすることができます。
使い始めるために、アカウント登録も必要ありません。

**[Chrome ウェブストア](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**
**[Firefox Browser ADD-ONS](https://addons.mozilla.org/ja/firefox/addon/bmxt/)** 

目の前のキーボードから「どこへでも行ける」と信じ、これからも機能を積み上げながら、人間に寄り添う道具として作り続けていきたいと考えています。

ぜひ動作デモのビデオもご覧になってください。


## 📺 デモ動画

**[BMXt 概要（1）](https://youtu.be/GP_JY038InM?si=n-XHKS112N3I8LJq)**

BMXt は、AI からキーボードまで、さまざまな方法で Web ブラウザを操作できる便利なツールです。

**[BMXt 概要（2）](https://youtu.be/B5LJTm9GWaM?si=yB2_jvI4xj61xZAb)**

BMXt は、AI からキーボードまで、さまざまな方法で Web ブラウザを操作できる便利なツールです。

**[MCP による Chrome / Firefox 同時操作](https://youtu.be/P-4FtQehh2s?si=C8jxvstlbMmIJSuW)**

未編集の生スクリーンキャプチャ。単一の MCP 対応チャット UI（Grok Build）から、稼働中の Google Chrome と Mozilla Firefox を同時に操作する様子を示します。

クラウド中継なし / ローカル WebRTC メッシュ + Rust CLI/MCP ハブ
ライブなブラウザプロファイル（非ヘッドレス）
実行コマンド: tab, dom, nav

タイムスタンプ:
- 0:00 プロンプト入力と並列初期化
- 0:24 Chrome と Firefox が同時に Google へ遷移
- 0:48 「BMXt extension」を並列検索
- 1:58 ストア URL の解決と新規タブで開く
- 2:26 Chrome ウェブストアと Firefox ADD-ONS に同時着地


## クイックスタート

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

`chrome://extensions` でデベロッパーモードを有効にし、**`.output/chrome-mv3-dev`** を読み込みます。詳細: **[開発](docs/ja/development.md)**。

## ドキュメント

| 文書 | 内容 |
|------|------|
| [概要と主要仕様](docs/ja/overview.md) | 技術概要、権限、再現ビルド、pnpm |
| [コマンド](docs/ja/commands.md) | トークン仕様、コマンド一覧、[`docs/ja/commands/`](docs/ja/commands/) 配下の個別仕様 |
| [アーキテクチャ](docs/ja/architecture.md) | プロンプト意味論、閉じた IR、bmxtRule / bmxtCandidate、ジョブ、コマンド追加 |
| [キーバインド](docs/ja/keybindings.md) | プロンプトのキーバインド |
| [開発](docs/ja/development.md) | 開発手順、テスト、レイアウト、ソース、リリースノート手順 |
| [ビルドとストア](docs/ja/build-and-store.md) | 本番ビルド、ストア申請、ライセンス、ロードマップ |
| **[`site/`](site/)** | GitHub Pages: プライバシー（`index.html`）、ウェルカム（`welcome.html`） |

パッケージ局所: [`tests/README.md`](tests/README.md)、[`hosts/README.md`](hosts/README.md)、[`hosts/cli/README.md`](hosts/cli/README.md)。

英語ドキュメント: **[`docs/`](docs/)**。

## ライセンス

このプロジェクトは [Apache License 2.0](./LICENSE) の下で公開しています。

## ロードマップ

1. UI および動作の設計／実装／テスト
2. 基本となる **tab** コマンド／ピッカー操作の見直し
3. ~~履歴、ブックマーク操作~~ — **完了**（`bookmark` / `history`。**[docs](docs/ja/commands/bookmark.md)** 参照）
4. 複数ターミナルでの動作
5. 純粋なコマンドラインでの動作や各種自動処理系への対応など — **進行中**（`bmxt exec` / **`bmxt mcp`**。視覚ループは **`tab -shot`** + 離散 **`nav`**）
6. **端末 CLI peer（`hosts/cli`）** — **[docs/ja/commands/cli.md](docs/ja/commands/cli.md)** · todo §10–§21。配布／同一 PC スモークの磨き込み
