# BMXt（日本語）

> 英語版: **[README.md](README.md)**。
>
> 詳細仕様: **[`docs/ja/`](docs/ja/README.md)**。公開ウェルカム／プライバシー: **[`site/`](site/)**（GitHub Pages）。

## 謝辞

BMXt は、キーボード中心のブラウジングと現代の拡張開発を可能にしてきたコミュニティとツールの上に立っています。

* いまなお比類ないモーダル編集の標準を築いた **Vim/Neovim コミュニティ**、およびキーボード優先の Web 操作を切り拓いた **[Vim](https://www.vim.org/)** や **[Vimium](https://github.com/philc/vimium)** などに深く感謝します。
* 本プロジェクトを支えるオープンソースのエコシステム — **React**、**TypeScript**、**Rust** と **WebAssembly**、**[WXT](https://wxt.dev/)** / **Vite**、そして Web 拡張の開発者コミュニティ — にも特別な謝意を表します。
* 拡張機能の配布の場を提供してくださる **[Chrome ウェブストア](https://chromewebstore.google.com/)**、および同ストアの拡張機能を **Android** 上で直接利用可能にしている **[Vivaldi](https://vivaldi.com/)** にも感謝します。
* 開発者の理想を実装へつなぐ増幅器として **[Cursor](https://cursor.com/)** にも感謝します。

## はじめに

**BMXt** は、Chrome 上で **キーボード中心のブラウザ操作** を実現するための UI です。
これを作ったのは、作者自身が既存のブラウザ体験に満足していないためです。

プロンプトとログという**ターミナル風**の見た目を持ちますが、古典的なターミナルエミュレータそのものというより、**ブラウザ全体を操るためのコマンド面**として幅広いイメージをもって設計しているものであり、楽な姿勢で手をキーボードに置いたまま、タブやウィンドウへ手を伸ばす回数を減らすことを目指しています。

**名称** — **Browser Manipulator X Terminal** をもじった **BMXt**：

- **X**
  - **UX** の改善
  - さまざまな人がクロスオーバーに扱える願い
  - コマンドの組み合わせによる倍々的拡張・無限性
- **t**
  - **T**erminal の頭文字
  - ユーザーのブラウザにプラスされる拡張機能、という意味を **t** に込める

いまはまだ道を作り始めたばかりですが、**[Chrome ウェブストア](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)** からインストールできます。
目の前のキーボードから「どこへでも行ける」と信じ、これからも機能を積み上げて、しかし人間に寄り添う道具として作り続けていきたいと考えています。

任意の **端末 CLI peer**（`hosts/cli` / **BMXtCLI**）を使うと、同じコマンド文法で接続中のブラウザをローカルシェルや **MCP** クライアントから操作できます。**`tab -shot`** は操作可能な要素の模式図（JPEG）と操作 path を返すので、エージェントは「見る → 操作（`nav -click` / `-type`）→ 再確認」を、実画面の画素スクショに頼らず進められます。詳細: **[docs/ja/commands/cli.md](docs/ja/commands/cli.md)** · [`hosts/cli/README.md`](hosts/cli/README.md)。

ぜひ動作デモのビデオもご覧になってください。

## 🛠 シードプロジェクト

このリポジトリは **Chrome 拡張（Manifest V3）＋ [WXT](https://wxt.dev/)** で動く専用シェルです。BMXt は **タブバーなしの独立 popup ウィンドウ**（`chrome.windows.create({ type: "popup" })`）で動作します（ツールバーアイコン直下の action popup ではありません）。技術選定の判断と確認／設計／テストは作者自身が、実装には AI アシスタント（Cursor）を100%使用して進めており、現段階では「動作の破綻をなくし、手触りを磨く」ための検証・種まきのフェーズと位置づけています。

## 📺 デモ動画

※デモムービーには全機能のうち、グループ作成に関する部分を収録しています。

https://github.com/user-attachments/assets/2e418356-cfce-479a-9880-185e542c5fad

## ♿️ ユニバーサルデザインの意図

BMXt は、エンジニア向けの効率ツールであるとともに、**できるだけ軽い操作負担で確実に操作できる導線**（マウス指向 UI への依存を減らす、キー操作の一貫性、IME との両立など）を重ねていくことを目指しています。

## クイックスタート

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

`chrome://extensions` でデベロッパーモードを有効にし、**`.output/chrome-mv3-dev`** を読み込みます。詳細: **[開発](docs/ja/development.md)**。

## ドキュメント

| 文書 | 内容 |
|------|------|
| **[`docs/ja/`](docs/ja/README.md)** | 索引 |
| [はじめに](docs/ja/introduction.md) | 謝辞・紹介・デモ・ユニバーサルデザイン（全文） |
| [概要と主要仕様](docs/ja/overview.md) | 技術概要、権限、ビルド、pnpm |
| [コマンド](docs/ja/commands.md) | トークン仕様、コマンド一覧、個別仕様 |
| [アーキテクチャ](docs/ja/architecture.md) | プロンプト意味論、閉じた IR、ジョブ、コマンド追加 |
| [キーバインド](docs/ja/keybindings.md) | プロンプトのキーバインド |
| [開発](docs/ja/development.md) | 開発手順、テスト、レイアウト、リリースノート |
| [ビルドとストア](docs/ja/build-and-store.md) | 本番ビルド、ストア申請、ライセンス、ロードマップ |
| **[`site/`](site/)** | GitHub Pages: プライバシー（`index.html`）、ウェルカム（`welcome.html`） |

英語ドキュメント: **[`docs/`](docs/README.md)**。

## ライセンス

このプロジェクトは [Apache License 2.0](./LICENSE) の下で公開しています。

## ロードマップ

1. UI および動作の設計／実装／テスト
2. 基本となる **tab** コマンド／ピッカー操作の見直し
3. ~~履歴、ブックマーク操作~~ — **完了**（`bookmark` / `history`。**[docs](docs/ja/commands/bookmark.md)** 参照）
4. 複数ターミナルでの動作
5. 純粋なコマンドラインでの動作や各種自動処理系への対応など — **進行中**（`bmxt exec` / **`bmxt mcp`**。視覚ループは **`tab -shot`** + 離散 **`nav`**）
6. **端末 CLI peer（`hosts/cli`）** — **[docs/ja/commands/cli.md](docs/ja/commands/cli.md)** · todo §10–§21。配布／同一 PC スモークの磨き込み
