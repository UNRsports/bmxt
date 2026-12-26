# aboutbmxt

<a id="aboutbmxt-ja"></a>

### `aboutbmxt`

**`aboutbmxt`** はウェルカムページを開き、**`aboutbmxt -system`** はブラウザ API 機能チェックを再実行します（install/update 後のプロンプト表示と同じレポート）。

| 入力 | 動作 |
|------|------|
| **`aboutbmxt`** | **`https://unrsports.github.io/bmxt/welcome.html`** を **`open_welcome_page`** 経由で開く（Service Worker → **`openWelcomePageTab`** / **`chrome.tabs.create`**）。クエリ **`lang`**（設定の UI ロケール）と **`v`**（インストール済み manifest 版）を付与。ターミナルには短い確認行が出る。 |
| **`aboutbmxt -system`** | 使用可能なブラウザ API（tabs / windows / tabGroups / bookmarks / history / scripting+host / WebRTC / FSA / Translator）を検査し、ターミナルに OK/NG 行を出す。Firefox では、この Enter 操作の直後に、外れている https / door の host 許可を `permissions.request` で求め、その結果をレポートに出す。許可画面が出ない、または NG のままなら、BMXt のツールバーボタンか Alt+Shift+C を押して許可し、再度このコマンドで確認する。一時アドオンでは about:addons から変更できない。**install/update** 後は同じレポートを予約し、次にプロンプト窓を開いたときに一度表示する。 |

**ページ内容**はリポジトリの **`site/`**（GitHub Pages）のみが正本です。**`site/welcome-content.json`** を編集します（バージョン履歴、任意の **`heroImage`** / **`heroImageMaxWidth`** / **`additionalImages`**；画像は **`site/welcome/`**）。拡張機能はこの JSON を同梱せず、ホストされた **`welcome.html`** の URL を開きます。

**関連（本コマンド以外）:** 拡張機能 **インストール** または **更新** 時は **`openWelcomePageOnUpdateIfNeeded`** が同じ URL を **バージョンごとに 1 回** **通常タブ** で開きます（**`LAST_SEEN_WELCOME_VERSION_KEY`** で記録）。手動プレビュー: **`https://unrsports.github.io/bmxt/welcome.html?lang=ja&v=0.96.3`** — 詳細は **[バージョンアップバナーとリリースノート](../development.md#version-upgrade-banner-ja)**。

**実装:** Rust **`cmd/aboutbmxt.rs`**、Effect **`open-welcome-page.ts`** / **`probe-capabilities.ts`**、能力検査 **`lib/features/capability/`**、URL 組み立て **`lib/features/welcome/welcome-external-url.ts`**、タブ起動 **`lib/features/welcome/open-welcome-page-tab.ts`**。

