# 本番ビルドとストア申請

<a id="production-build-ja"></a>

## 本番ビルド

```bash
pnpm run build              # 両方 → .output/chrome-mv3 + .output/firefox-mv3
pnpm run build:chrome       # Chrome のみ → .output/chrome-mv3
pnpm run build:firefox      # Firefox のみ → .output/firefox-mv3
```

ストア提出用 zip: **`pnpm run package`**（Chrome + Firefox）/ **`package:chrome`** / **`package:firefox`** → `.output/bmxt-<version>-{chrome|firefox}.zip`。

### Firefox — 一時アドオンとして読み込み

WXT の Firefox MV3 **dev** ランナーは制限が多いため、ローカル確認は次を推奨します。

1. **`pnpm run build:firefox`**
2. Firefox → **`about:debugging#/runtime/this-firefox`** → **一時的なアドオンを読み込む…**
3. **`.output/firefox-mv3/manifest.json`** を選択
4. ツールバーから BMXt を開くか、Firefox フォーカス中に **Alt+Shift+C**（manifest は Gecko のキー順。Chrome は **Shift+Alt+C** のまま。Firefox に OS 全体の `commands.*.global` は無い — 効かないときは **about:addons** → 歯車 → **ショートカットの管理**）
5. **再読み込み**で https のサイトアクセスが外れたとき、一時アドオンは about:addons から戻せない。ツールバーボタンか **Alt+Shift+C** を押して許可し、`aboutbmxt -system` で `scripting + https host` が ok になったことを確認する。

AMO レビュー用には **`pnpm run package:firefox`** → **`.output/bmxt-<version>-firefox-sources.tar.gz`** を添付し、**[`hosts/firefox/AMO_SOURCE.md`](../../hosts/firefox/AMO_SOURCE.md)** に従う（`gecko.id` **`bmxt@unrsports`**、`gecko.strict_min_version` **140.0**）。Firefox の互換は **デスクトップのみ**とし、manifest に `gecko_android` は置かない。アップロード後は Developer Hub で、その版の互換に **Android が無い**ことを確認する。Chrome ウェブストアにはスマホ可否の切替が無いので、説明文でスマホ版ブラウザ非対応を明示する。

<a id="store-submission-ja"></a>

## ストア提出（参考）

**Chrome ウェブストア** — ローカルでビルドして zip:

```bash
pnpm run build:chrome
pnpm run package:chrome   # .output/bmxt-<version>-chrome.zip を出力
```

[WXT の公開ガイド](https://wxt.dev/guide/essentials/publishing) や [Browser Platform Publish (bpp)](https://bpp.browser.market) で自動提出できます。本リポジトリには **`.github/workflows/submit.yml`**（手動 **`workflow_dispatch`**）があり、**`pnpm run build:chrome`** → **`pnpm run package:chrome`** のあと **`.output/bmxt-*-chrome.zip`** を **`PlasmoHQ/bpp@v3`** でアップロードします。ストア認証情報は GitHub secret **`SUBMIT_KEYS`** のみに置き、コミットしないでください。

**Firefox（AMO）** — Chrome 提出ワークフローとは別に行う:

```bash
pnpm run build:firefox
pnpm run package:firefox
# → .output/bmxt-<version>-firefox.zip
# → .output/bmxt-<version>-firefox-sources.tar.gz   （AMO ソースレビュー）
```

両ホスト同時: **`pnpm run package`**。詳細は **[`hosts/firefox/AMO_SOURCE.md`](../../hosts/firefox/AMO_SOURCE.md)**（Developer Hub の AMO **Experimental** 表示フラグの解除方法を含む — XPI 本体には含まれない）。

<a id="license-ja"></a>

## ライセンス

このプロジェクトは [Apache License 2.0](../../LICENSE) の下で公開しています。
