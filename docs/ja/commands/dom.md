# dom

<a id="dom-command-ja"></a>

### `dom`

**役割:** **`dom` はインベントリ**（要素ツリー／path の取得。CLI では任意で遅延ロード観察）。**`nav` は操作**（選んだ path への click / move / type）。HUD 探索を `dom` に混ぜない。

- **`dom` 単体 + Enter** で利用案内を表示し、プロンプトを **`dom `** に戻して第二トークン入力を待つ（manifest の `subcommands` がある第一コマンドと同じ continuation）。
- **`dom -list`** + **Enter**（プレーン、既定 **`--normal --html`**）は **`RUN_CMD`** → **`dom_list`** effect → **`ListResult`** プレーン行をログに出力（フル出力＋スクロール、末尾サマリー）。scriptable な **https** のみ（必須 **`host_permissions`**。`chrome://extensions` でサイトアクセスをオフにしている場合は再有効化）。
- **`dom -list … | picker`** + **Enter** で DOM ピッカー列を開く（UI 経路）。裸の **`dom -list … | picker`** では mode／flavor 未確定時にオプションメニューを表示することがある（**[列の開き方](picker-and-tabs.md#picker-ui-ja)**）。
- **`dom -list [--normal|--with] [--html|--react] [--tag] [--paths] [<pattern>]`** は直前にフォーカスした通常ウィンドウの**アクティブタブ**を対象に `chrome.scripting` で読み取り専用ヘルパーを注入し DOM 行を取得する。**`chrome://`**・Chrome Web Store・**`chrome-extension://`** 等はエラー行として拒否される。
- **`--normal`**（省略時は既定）— 全 DOM ツリー；**`↑`/`↓`**（または **`j`/`k`**）でジャンプ可能行にフォーカス；対象タブが該当ノードへスクロール。**`--manual`** page-active 時は **`Alt+↑`/`↓`** でページジャンププレビュー。
- **`--with`** — **`↑`/`↓`**（または **`j`/`k`**）でページスクロール；ビューポート内要素をフラット表示；**`Alt+↑`/`↓`** でピッカー内の要素ハイライト。**`→`** で機能メニュー（リンク等）。
- **`--html`**（既定 flavor）と **`--react`** はピッカー上のノード表示ラベルの違いのみ。
- flavor の後ろのトークンはすべて連結され、出力行に対する**部分一致**フィルタになる（大文字小文字は ASCII 範囲で折りたたみ）。**正規表現ではない**。パターンを ASCII の `"` / `'` で1重に囲んだ場合は外側を1回だけ除去する。
- **`--paths`** は取得した各行に点区切りの DOM パスを付ける。ローカル一覧は `--paths` を付けたときだけ付ける。遠隔一覧と MCP の `dom_list` は、peer が feature `dom_list_paths` を告知していれば既定で付ける。4,000 行で打ち切ったときは、最終行にその旨を出す。
- **共有 peer ワンショット**（拡張プロンプト + CLI / MCP）: **`dom -list --device <id> --tab <n> […]`**。任意の **`--scroll-scan`** で **遅延ロード**を観察する: peer が **`--scroll-step-vh`**（既定 **100**）ずつスクロールし、短い settle のあと再キャプチャ、指紋が連続 **`--scroll-stable`** 回（既定 **2**）変わらないか **`--scroll-max`**（既定 **8**）に達したら停止。stdout に **`scroll-scan:`** メタ行（`reason=stable_diff|max_steps|scroll_failed`）。無限スクロール頁は多くの場合 **`max_steps`** で止まる。得た path は **`nav -click|-move|-type`** で操作する。

