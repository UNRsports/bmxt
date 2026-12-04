# 本番ビルドとストア申請

<a id="production-build-ja"></a>

## 本番ビルド

```bash
pnpm run build
```


成果物は `.output/chrome-mv3` / `.output/firefox-mv3` 配下に出力されます。ストア提出用 zip は **`pnpm run package`**（両ホスト）または **`package:chrome`** / **`package:firefox`**（`.output/bmxt-<version>-{chrome|firefox}.zip`）。

<a id="store-submission-ja"></a>

## ストア提出（参考）


ローカルでビルド・zip:

```bash
pnpm run build
pnpm run package:chrome   # .output/bmxt-<version>-chrome.zip を出力
```

[WXT の公開ガイド](https://wxt.dev/guide/essentials/publishing) や [Browser Platform Publish (bpp)](https://bpp.browser.market) で自動提出できます。本リポジトリには **`.github/workflows/submit.yml`**（手動 **`workflow_dispatch`**）があり、**`pnpm run build:chrome`** → **`pnpm run package:chrome`** のあと **`.output/bmxt-*-chrome.zip`** を **`PlasmoHQ/bpp@v3`** でアップロードします。ストア認証情報は GitHub secret **`SUBMIT_KEYS`** のみに置き、コミットしないでください。
<a id="license-ja"></a>

## ライセンス


このプロジェクトは [Apache License 2.0](../../LICENSE) の下で公開しています。

<a id="roadmap-ja"></a>

## ロードマップ

1. UI および動作の設計／実装／テスト
2. 基本となる **tab** コマンド／ピッカー操作の見直し
3. ~~履歴、ブックマーク操作~~ — **完了**（`bookmark` / `history` コマンド、Family `--open|--save|--both`、ZIP バックアップ。**[`bookmark`](#bookmark-command-ja)** · **[`history`](#history-command-ja)** · todo §9）
4. 複数ターミナルでの動作
5. 純粋なコマンドラインでの動作や各種自動処理系への対応など
6. **端末 CLI peer（`hosts/cli`）** — Family DataChannel peer + localhost 自動接続 + **`bmxt exec`** ワンショット + **`bmxt mcp`** stdio ファサード + **`bmxt daemon`** 接続ホスト（OS 非依存停止）+ **`bmxt system`** プロセス一覧／pid 停止 + Profile I/O ゲート + bookmark/history／ブラウザ間送信 + peer **`aboutbmxt`/`dom`/`nav`** + コマンド正本 picker / **`--focus`** + メイン画面候補メニュー（**[端末 CLI peer](#terminal-cli-peer-ja)** · todo §10–§21）。配布／同一 PC スモークの磨き込み
