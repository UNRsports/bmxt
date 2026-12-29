# setting

<a id="setting-ja"></a>

### `setting`（`setting -list` / `setting -set` / `setting -exit -list`）

UI 表示言語と **ターミナル＋ピッカー列の外観**は、専用の **設定ピッカー**列または **ワンショット `setting …` 行**で編集します。**正本**は常に **`chrome.storage.local`** の **`bmxt_ui_settings_v1`**（`lib/features/extension-storage/keys.ts`）。**任意のディスクミラー**は File System Access API（ユーザーが選んだフォルダ）または **CLI bridge**（同じ PC の BMXt-CLI）；モードは **`bmxt_ui_settings_storage_v1`** に保存。

**コマンド経路（ワンショット／CUI 移行後）:** Rust **`cmd/setting.rs`** が第二トークンを解釈し **UiAction**（`setting_set`、`setting_export` など）を返す。設定ピッカーはストレージを直接書き換えず、同じ行を組み立て（`lib/features/picker/build-setting-command-line.ts`）て **`submitConstructedLine`** する。適用は **`apply-ui-action.ts`** → **`setting-cui-apply.ts`** / **`setting-cui-ops.ts`**。

| 入力 | 動作 |
|------|------|
| 単独 **`setting`** + **Enter** | 利用案内を表示し、**`setting `** に復帰（continuation）。Tab 補完は **`-list`** / **`-set`** / **`-export`** / **`-import`** / **`-exit`**（および関連ワンショット）。 |
| **`setting -list`** + **Enter** | 現在 UI 設定の **プレーン一覧**（**`-list` レジストリ**の `setting.field` 行）。 |
| **`setting -list | picker`** + **Enter** | **setting** ピッカー列を開く（committed 設定のミラー）。適用はワンショット行を submit。 |
| **`setting -set <key> <value>`** + **Enter** | 検証のうえ **即保存**（下記の閉集合キー）。 |
| **`setting -export`** / **`-import`** | zip バックアップ書き出し／zip ファイルピッカー→即保存。 |
| **`setting -log-export`** | この窓を開いてからのログ全体を平文（`bmxt-prompt-log-YYYYMMDD-HHMMSS.txt`）でダウンロードする。`clear` で消した行、表示上限 5000 行から外れた行、閉じたセッション、`[sync]` の[活動記録](sync.md#sync-prompt-session)（`log-level` で隠した行を含む）も含む。セッションが複数あれば番号付きの見出しで区切る。記録は上限なしで窓のメモリにだけ持つため、長く開くほどメモリを使い、閉じると消える。パスワードと確認用の符号はログに残らず、招待 · 接続の符号は伏せるが、URL や題名は含まれることがある。複合行の中でも使える。ブラウザの窓専用で、door と MCP は拒否し、CLI の REPL は拡張での実行を案内する。 |
| **`setting -bg-import [--picker]`** | 背景画像ファイルピッカー（任意 **`--picker`** レイヤ）。 |
| **`setting -reset-default`** | 外観を既定に戻して保存。 |
| **`setting -restore-setup`** | 直近の `bmxt setup` の設定送信で上書きされる前に退避した UI 設定を復元し、退避を削除する（拡張機能のみ）。setup の設定送信は内部へ書いたあとディスクミラーへ書く。ミラーへ書けなくても保存先のモードは変わらない。 |
| **`setting -storage internal\|external\|bridge`** | UI 設定の保存先モード切替。正本は常に **`internal`**。**`external`** は選択フォルダへミラー（File System Access API。Firefox 不可）。**`bridge`** は同一 PC の BMXt-CLI へミラー。 |
| **`setting -pick-dir`** / **`-reload`** | FSA の親フォルダ再選択（`-pick-dir`、FSA 専用）。**`-reload`** はディスク（FSA · CLI bridge · Vault）から設定と snapshot を内部へ読み戻す。 |
| **`setting -snapshot-storage bundled\|vault\|internal\|external\|bridge`** / **`-snapshot-pick-dir`** | snapshot 保存先。**`bundled`** は設定モードに追従。独立指定も内部の snapshot ストア（**`bmxt_snapshots`**）を残し、ディスクはミラー。vault モード時の Vault 再選択。 |
| **`setting -sync-guide`** | Family sync セットアップ案内行を表示（msgs のみ）。 |
| **`setting -save`** / **`setting -cancel`** | 互換エイリアス: 設定列を閉じるのみ（破棄する下書きなし）。 |
| **`setting -exit -list`** + **Enter** | 当該セッションの設定ピッカー列を閉じる。 |

`setting -set` の値と、取り込む `settings.json`（zip · 外部フォルダ · `bmxt setup`）は Rust（`bmxt-core`）が検証する。拡張と CLI は同じ規則。不正な保存値は既定に戻し、バンドルが指せる画像はバンドル内のファイル（`png` / `jpg` / `jpeg` / `webp`）だけ。

**`setting -set` キー（閉集合）**

| キー | 値 |
|------|-----|
| **`locale`** | **`ja`** / **`en`**（**0.96.1** 以降の既定は **`en`**） |
| **`edit-picker`**, **`ime-candidate-help`**, **`prompt-fire`** | **`on`** / **`off`** |
| **`search-legend`** | **`text`** / **`emoji`** / **`text_emoji`** |
| **`log-level`** | **`warn`** / **`info`** / **`debug`** / **`trace`** / **`default`** |
| **`fg`**, **`bg-color`**, **`picker-fg`**, **`picker-bg-color`**, **`search-hit-highlight`**, **`search-jump-highlight`**, **`sync-link-bg`**, **`sync-link-fg`** | hex 色、または **`default`** / **`reset`** でクリア |
| **`size`**, **`picker-size`** | 例 **`14px`**、またはクリア用トークン |
| **`font`**, **`picker-font`** | フォント名、またはクリア用トークン |
| **`bg-image`**, **`picker-bg-image`** | クリアのみ（**`default`** / **`reset`**）。取込は **`-bg-import`** |
| **`sync-hold-ms`**, **`cli-door-retry-ms`** | ミリ秒、または **`default`** |

**即時確定**

- 検証済み適用（ピッカー選択、編集 Enter、画像取込／削除、reset、zip import、storage-reload）のたびに、まず **`bmxt_ui_settings_v1`** へ書き、外部 / bridge モードでは FSA バンドルまたは CLI bridge へミラーしてからライブ UI を更新する。起動時は内部だけを読む。ディスクの読み戻しは **`setting -reload`** だけ。
- 色／フォントのインライン入力は **`editDraft`** にバッファし、Enter で検証してから保存。途中の hex はプレビューのみで、キー入力ごとに書かない。
- 下部 **Preview** は現在の（committed）外観と、編集中のプレビューを表示。
- **`prompt-fire: on`** の打鍵／削除エフェクトは BMXt ウィンドウ全体のキャンバスに描画する（プロンプトキャレット付近のみではない）。**Firefox / Gecko** では、プロンプトの **候補メニュー** が開いているときキャレット近傍の **menu-lite** 経路（`shared/lib/features/prompt-effects/`）に切り替わり、メニューの応答性を保つ。Chromium はメニュー開でもフル品質のまま。

**保存先（拡張機能内／FSA／CLI bridge）**

正本は常に **`bmxt_ui_settings_v1`**。モードは **`bmxt_ui_settings_storage_v1`** にだけ置く。

| モード | 動作 |
|--------|------|
| **拡張機能内**（既定） | 設定は **`bmxt_ui_settings_v1`** のみ。File System Access API は使わない。 |
| **外部フォルダ** | ユーザーが親フォルダを一度選択。適用のたびに内部へ書き、そのあと親フォルダ下の**設定バンドル**へミラー（下記）。起動時にディスクを優先しない。**`setting -reload`** でバンドルを内部へ読み戻す。File System Access API が無い環境（Firefox）では使えない。 |
| **CLI bridge** | 適用のたびに内部へ書き、同一 PC の BMXt-CLI が Family DataChannel（feature **`file_transfer`**）経由で **`~/.config/bmxt/bridge/<chrome\|brave\|firefox>/bmxt-ui-settings/`** へ書く。FSA は不要。CLI が未接続か古いときはモード切替が失敗し、内部のまま。ミラーだけ失敗したときは内部保存を残し、書き込み失敗を案内する。ファイルの転送中はプロンプトが進捗を表示して待つ。**Ctrl+C** で中断すると送信中のファイルを破棄し、完了済みのファイルは残す。 |

**ピッカー行（storage）:** **storage** — 内部 / 外部（FSA 利用可能時のみ） / bridge；外部時は **storage-pick-dir**；ディスク保存先が有効なとき **storage-reload**。保存先の切り替えは即時確定。**manifest 権限の追加なし** — FSA のフォルダアクセスはブラウザのピッカーでランタイム許可。CLI bridge は localhost CLI への既存 Family 接続を使う。

**バックアップバンドル形式（zip export/import・外部ディレクトリ・CLI bridge 共通）**

zip **export**、zip **import**、**外部 save**、**CLI bridge** は**同一のオンディスクレイアウト**（**`settings-export.ts`**、**`settings-bundle-layout.ts`**）:

```
bmxt-ui-settings/          ← 選んだ親フォルダの下（既に settings.json があるフォルダを選んだ場合はそのフォルダ自体）
  settings.json            ← version フィールド（現行 2）；locale・外観；画像は相対ファイル名
  background-image.png     ← 全体 bg-image 設定時（jpg/webp も可）
  picker-background-image.*  ← ピッカー個別 bg-image 設定時
```

- **export** — 同じファイル構成の zip をダウンロード（ポータブルバックアップ）。
- **import** — zip を読み込み **即保存**。
- **外部 save** — 適用のたびにバンドルディレクトリへ同じファイルを書き込み；画像削除・差し替え時は古い `background-image.*` / `picker-background-image.*` を削除。
- **CLI bridge** — 同じ PC の CLI が同じレイアウトを `~/.config/bmxt/bridge/<chrome|brave|firefox>/bmxt-ui-settings/` に書き込む。

**後方互換**

リリースで UI 設定の形やオンディスク形式を変えるとき:

1. **`settings.json`:** **`version`** を上げる場合は **`parseSettingsExportJson`** に旧版分岐を残す（現状 **v1** / **v2**）。新しい JSON フィールドは任意とし、実行時は **`normalizeUiAppearance`** 等で正規化。
2. **バンドル内の定番ファイル名**（`settings.json`、`background-image`、`picker-background-image`、ディレクトリ名 **`bmxt-ui-settings`**）は安定した契約 — 変更する場合は移行経路と README 更新が必須。
3. **旧バージョンの拡張機能**が書いたバンドル／zip は、新版で **import** または **storage-reload** により読み込めること。
4. 実装者向けルール（テスト・ドキュメント）は **`.cursorrules`** の **UI 設定の永続化** 節を参照。

**メイン一覧（ピッカー）**

| 行 | 内容 |
|----|------|
| **language** | `--japanese` / `--english`（UI 表示言語） |
| **edit-picker** | **`on`** — ピッカー列専用の行を追加；**`off`** — ピッカー列は全体外観に従う |
| **ime-candidate-help** | **`on`**（既定、**0.8.7 以降**）— 候補メニュー右にコマンド説明（usage）を表示；**`off`** — トークン列のみ |
| **prompt-fire** | **`off`**（既定）— 入力／削除エフェクトなし；**`on`** — 入力は炎、削除はキラキラ砕け散り（Firefox: 候補メニュー開中は **menu-lite**） |
| **search-legend** | **`text`**（既定）— スコープ凡例をテキストのみ（`[history]`）；**`emoji`** — 絵文字のみ（`[⏱️]`）；**`text_emoji`** — 併用（`[⏱️ history]`）。アイコン: 履歴 ⏱️、ブックマーク 🔖、ページ 📄、スナップショット 📷️。検索ピッカーおよび `search -list` プレーン出力に適用 |
| **log-level** | **`info`**（既定）— プロンプトに表示する `[sync]` の[活動記録](sync.md#sync-prompt-session)の最も低い重要度。**`warn`**（拒否や失敗）、**`info`**（承認 · 書き換え · 許可を使ったページ読み取りも）、**`debug`**（読み取りや実行結果も）、**`trace`**（生存確認を含むすべての通信）。**`default`** で `info` に戻る。入力したコマンドとその出力は常に表示し、`setting -log-export` は全行を保存する。`setting -reset-default` では変わらない |
| **fg**, **bg-color**, **size**, **font**, **bg-image** | 全体外観（`edit-picker` **off** 時はターミナル＋ピッカー共通） |
| **fg (picker)** など | **`edit-picker: on`** のみ表示；ピッカー列の上書き（未設定は全体を継承） |
| **reset-default** | 確認後、外観を既定に戻して保存 |
| **storage** | **拡張機能内**（既定）、**外部フォルダ**（File System Access API）、または **CLI bridge**；**保存先** 参照 |
| **storage-pick-dir** | （外部モード）バンドル用の親フォルダを選び直す |
| **storage-reload** | ディスク（FSA · CLI bridge · Vault）から設定と snapshot を内部へ読み戻す |
| **snapshot 保存先** | **設定と同梱**（既定）、**拡張機能内のみ**、**外部フォルダ**、**CLI bridge**、または **Obsidian Vault**（FSA）；Vault モード時は **snapshot-vault-pick-dir** で Vault を選び直す |
| **export** | zip ダウンロード（`settings.json` v2 + `background-image.*`；設定時は `picker-background-image.*` も） |
| **import** | zip を読み込み即保存 |

**外観のルール**

- **`edit-picker: off`（既定）:** **全体**テーマ1つ。背景画像は **ターミナル＋ピッカー列の split 行**に1枚で描画し、**両列をまたいで連続**（`html` の `data-bmxt-unified-bg`）。
- **`edit-picker: on`:** ターミナルとピッカー列で別テーマ可。プレビューは **Terminal** と **Picker** を横並び。

**ピッカーキー（setting 列）**

| キー | メイン一覧 | 選択サブ一覧（言語・サイズ等） | 詳細／編集（fg・色・font） |
|------|-----------|------------------------------|---------------------------|
| **↑** / **↓** | ハイライト移動 | ハイライト移動（現在値を事前ハイライト） | — |
| **→** / **Enter** | サブ画面へ／即時実行（export/import） | 選択を保存してメインへ | インライン編集開始／Enter で保存 |
| **←** | 詳細バー／プロンプト帯へ戻る（他ピッカーと同じ） | メインへ戻る | 編集キャンセルまたはメインへ |
| **Esc** | **プロンプト**へ（列は開いたまま） | メインへ戻る | 編集キャンセルまたはメインへ |

全サイドピッカー共通契約: **←** = 戻る／列を離れる · **→** = 進む／選択（`side-picker/interaction/picker-exit-to-detail-bar.ts`、`picker-key-event.ts`）。色（hex）は編集中にリアルタイムプレビュー（未確定のキー入力はストレージへ書かない）。

**実装:** Rust **`cmd/setting.rs`**；TS 適用 **`setting-cui-apply.ts`** / **`setting-cui-ops.ts`** / **`setting-set-args.ts`**；ピッカー→行組み立て **`build-setting-command-line.ts`**；永続化 **`settings.ts`**、**`settings-export.ts`**、**`settings-external-storage.ts`**、**`settings-bundle-layout.ts`**、**`settings-bridge-storage.ts`**、**`storage-bridge-client.ts`**、**`cli-relay.ts`**、**`lib/features/file-transfer/`**；ログ **`log-level.ts`** と **`lib/features/prompt-log/`**；打鍵 FX **`lib/features/prompt-effects/`**；ピッカースロット **`setting`**（**`lib/features/side-picker/`**）；シェル配線 **`bmxt-shell.tsx`** / **`useSettingPickerShell.ts`** / **`apply-ui-action.ts`**。

