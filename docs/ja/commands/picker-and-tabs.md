# picker-and-tabs

<a id="picker-ui-ja"></a>

### ピッカー UI（横並び列）

プロンプトからリストピッカーを開いたとき、**`lib/features/bmxt-window/bmxt-shell.tsx`** はフォーカス中のセッションリーフを次の横並びにします。

**ターミナル（ログ＋プロンプト）** | **tabs**（表示時） | **search**（表示時） | **dom**（表示時） | **setting**（表示時） | **bookmark**（表示時） | **history**（表示時）

同一ペイン内で複数のピッカー列を同時に開けます。セッション状態はリーフごとの **`sessionPickers`**（`tabs` / `search` / `dom` / `setting` / **`bookmark`** / **`history`** スロット）。BMXt **ウィンドウが開いている間**、**開いている列・`paneFocus`・タブピッカーのハイライト／マーク・ツリー開閉**は **UI メモリ**に保持（Service Worker ではない）。ウィンドウを閉じて開き直すと新規状態（**[BMXt プロセスのライフサイクル](lifecycle.md#bmxt-process-lifecycle-ja)**）。列の描画は **`SessionPickerColumns`**（**`PICKER_SLOT_ORDER`**: tabs → search → dom → setting → **bookmark** → **history**）。

**4 層（サイドピッカー）**

| 層 | 役割 | 主なパス |
|----|------|----------|
| ① 親ターミナル | ログ・プロンプト・ピッカー起動／閉じる | `lib/features/bmxt-window/bmxt-shell.tsx`, `bmxt-terminal.tsx` |
| ② パネルホスト | 列クロム・青枠・クリックでアクティブ化 | `lib/features/side-picker/panel/picker-panel-host.tsx` |
| ③ コマンドラッパ | スロット入口・keyboard 配線 | `url-list-picker-wrapper.tsx`, `dom-picker-wrapper.tsx`, `tabs-picker-wrapper.tsx`, `setting-picker-wrapper.tsx`, **`bookmark-picker-wrapper.tsx`**, **`history-picker-wrapper.tsx`** |
| ④ コマンド本体 | フラット行 / 階層行 / 設定 | `PlainTextPickerBody`（search/dom 行）, `TabsUrlListPicker` + `TabPickerRowList`（tabs）, **`TreePickerBody`**（bookmark / history）, `dom/dom-prompt-render.tsx`, `setting-picker-body.tsx` |

**共有 keyboard:** **`usePlainPickerKeyboard`**（`lib/features/side-picker/hooks/`）が `/`, `:`, `n`/`N`, **`Esc` → プロンプト**, 縦移動, **Ctrl+←/→** 列ストリップを interaction kernel 経由で処理。**search** / **dom** 行一覧はそのまま利用。**tabs** は **`useTabPickerPlainExtensions`**（`lib/features/tabs/use-tab-picker-plain-extensions.ts`）で bulk/edit・`#` / `Tab`・Shift 範囲・段階 **`Esc`** を追加。**bookmark** / **history** は **`useTreePickerKeyboard`**（`lib/features/side-picker/tree/`）— **←/→** 折りたたみ、**Space** マーク、**Enter** / **→** 操作メニュー、共有の `/` / `n` / `N` / `:nohlsearch`。

**共有リスト chrome:** **`PickerListShell`**（`chrome/picker-list-shell.tsx`）— headline・不可視 IME・リストスロット・検索/コマンドフッタ。**tabs** は **`TabsUrlListPicker`** 経由。**bookmark** / **history** は同一シェル上の **`TreePickerBody`**（フォルダまたは月→日→訪問ツリー）。**search** / **dom** 行一覧は現状 **`PlainTextPickerBody`**（同一 CSS・仮想スクロールあり。将来 `PickerListShell` に寄せ可能）。

**`PickerEntry`（search）**

search のヒットは描画前に **`PickerEntry`**（`url`, `source`, 表示行）に正規化します。**`[history]`** / **`[bookmark]`** 行は **`→`** でピッカー内 **開き先** ツリー、結果行の **`Enter`** は **`open_url_new_tab`**（または page ジャンプ）。実装は **`lib/features/search/search-open-destination.ts`**、**`open-search-picker-entry.ts`**、配線は **`bmxt-shell.tsx`**。

**フォーカスと青枠**

- **`paneFocus`** がキー入力を受け取る列を表します: `terminal` → `tab` → `search` → `dom` → `setting` → **`bookmark`** → **`history`**（未表示の列は飛ばす）。
- フォーカス中の列に **青い枠**（`.bmxt-split-pane--focused`）が付きます。
- 列が **新しく開いた** とき、または **詳細バー** からフォーカスが移ったとき、キーボードフォーカスと青枠がその列へ移ります。フォーカスされたピッカー列は他列より **左へアニメーション** します（`usePickerColumnFlip`）。
- **Ctrl+← / Ctrl+→** でアクティブセッション内の列を移動します。**2 つ以上**のターミナルセッションがあるときは **Ctrl+← / Ctrl+→** でアクティブセッションも循環します（**[`session`](session.md#session-ja)** 参照）。
- 列をクリックしても同様にアクティブ化されます。

**詳細バー（プロンプト下のモードステータス列）**

ピッカーが開いている間（または nav / 翻訳アシストが有効な間）、各モード用の **詳細バー**（`tab` / `search` / `dom` / `setting` / **`bookmark`** / **`history`** / `nav` / `translate`）がプロンプト下に表示されます。**ターミナル**列フォーカス時の共通キー:

| キー | 動作 |
|------|------|
| **`→`**（キャレットが **行末**） | 左端の表示中詳細バーを選択 |
| **`←`**（詳細バーから） | プロンプトへ戻る（**nav オーバーレイ ON 中は無効** — 矢印はページカーソル用） |
| **`Tab`** / **`Shift+Tab`** | 表示中の詳細バーを循環（**nav オーバーレイ ON 中は停止**） |
| **`Alt`**（tab / search / dom 詳細バー） | **`--auto` / `--manual`** page-active を切替（保存される） |
| **`Alt`**（nav 詳細バー） | nav オーバーレイ **ON** / **OFF** |
| **`→`**（詳細バーから） | 対応するピッカー列へ入る（列は左へアニメーション） |
| **`Ctrl+C`**（詳細バーから） | 対応する picker 列を閉じる（**tab** / **search** / **dom** / **setting** / **bookmark** / **history**）。**nav** 詳細バー選択時は **nav を disarm** |

nav オーバーレイ **ON** 中はフォーカスを **nav 詳細バーに固定**（typing モードのみ一時例外）。各バーにはモード別ヒントが出ます。配線は **`lib/features/bmxt-window/use-detail-bar-keyboard.ts`** の **`useDetailBarKeyboard`**。

**`Esc` と閉じる操作**

- **`Esc` ではピッカー列は閉じません。** 各ピッカーの最上位で **`Esc` を押すと、起動したセッションの BMXt プロンプトへ戻ります**（列は表示されたまま）。
- **タブピッカーのみ:** サブモードは **`Esc` で段階的に解除**（`#` → `:` コマンドモード → `/` 検索 → バルクサブモード → **プロンプトへ**）。詳細は [タブピッカー](#tabs-tab-picker-ja)。
- **列を閉じる**（同一セッションのプロンプトから）:

| コマンド | 閉じる対象 |
|----------|------------|
| `tab -exit -list` | タブピッカー（対話的 **`group new`** 含む） |
| `search -exit -list` | search リストピッカー |
| `dom -exit -list` | DOM リストピッカー（権限確認パネル含む） |
| `setting -exit -list` | 設定ピッカー |
| **詳細バー `Ctrl+C`** | **bookmark** / **history** 列も閉じる（専用 `*-exit -list` は未実装） |

Service Worker の **`run`** は `*-exit -list` で案内行を返すだけで、実際の閉じる処理はウィンドウ UI が行います。

**列の開き方（UI 優先 — `<list> | picker` またはピッカー専用フロー）**

| 入力 | 動作 |
|------|------|
| `tab -list | picker` / `tab -list -url | picker` | タブピッカー列を開く |
| `group new`（タブ ID なし） | **group-new** variant のタブピッカー列 |
| `search -list` のみ（末尾スペースなし）+ **Enter** | **`search -list `** に復帰（continuation） |
| `search -list … | picker` + **Enter** | **search** ピッカー列で検索実行。**`[snapshot]`** 行の **`→`** は元ページ / snapshot ファイルの選択へ進み、**Enter** は `snapshot --open-url` または `snapshot --open-file` を送る（**[`search`](search.md#search-command-ja)** 参照） |
| `dom -list … | picker` のみ + **Enter** | mode／flavor 未確定時は `--normal` / `--with` / `--html` / `--react` のオプションメニュー |
| `dom -list … [--normal|--with] [--html|--react] … | picker` + **Enter** | DOM 取得後、dom 列を開く |
| `setting -list | picker` + **Enter** | 設定ピッカー列を開く（**[`setting`](setting.md#setting-ja)** 参照） |
| `bookmark -list … \| picker` + **Enter** | **bookmark** ツリーピッカー（フォルダツリー。操作は typed CUI 行） |
| `history -list … \| picker` + **Enter** | **history** ツリーピッカー（月→日→訪問。操作は typed CUI 行） |
| `translate -on` + **Enter** | 翻訳アシストを有効化（プロンプトにフォーカス維持） |

**プレーン `-list`（ターミナルログ・列なし）** — **`tab -list`** / **`dom -list`** / **`search -list`** / **`session -list`** / **`setting -list`** / **`bookmark -list`** / **`history -list`** が既定。対話列は **`<list> | picker`**。出力スキーマは **`bmxt-list/1`**（**[`-list` 出力レジストリ](../architecture.md#list-commands-registry-ja)** 参照）。

**ツリーピッカー（`bookmark -list | picker` / `history -list | picker`）**

共有 chrome: **`lib/features/side-picker/tree/`**（`TreePickerBody` · `useTreePickerKeyboard` · fold/search）。操作は必ず **`submitConstructedLine`**（プロンプトと同じ文法行。ピッカーから `chrome.bookmarks` / `chrome.history` を直接呼ばない）。

| キー / 操作 | bookmark | history |
|-------------|----------|---------|
| **↑ / ↓** | ハイライト移動 | 同左 |
| **← / →** | フォルダの折りたたみ／展開 | 月・日の折りたたみ／展開 |
| **Space** | 葉またはフォルダをマーク（混在不可） | 訪問・日・月をマーク（混在不可） |
| **Enter** / **→**（行上） | 操作メニュー: open / remove / move / **send**（`--open` / `--save` / `--both` + ピア選択） | 操作メニュー: open / delete / delete-range |
| **/** · **n** / **N** · **`:nohlsearch`** | 共有の絞り込み／次マッチ | 同左 |
| **Esc** | プロンプトへ（列は開いたまま） | 同左 |
| 列を閉じる | 詳細バー **`Ctrl+C`** | 同左 |

**設定ピッカー列（`setting -list | picker`）**

- 適用はワンショット **`setting …`** 行（`build-setting-command-line.ts`）経由で即保存；プレビューは committed 設定のミラー — **[`setting`](setting.md#setting-ja)** 参照。
- 列最上位の **`Esc`** は **プロンプト**へ（列は開いたまま）。閉じるは **`setting -exit -list`**。
- キー配信は **`useSettingPickerKeyboard`**（`lib/features/setting/use-setting-picker-keyboard.ts`）。search/dom の `/` / `n` / `N` モデルとは別。

**プレーンリスト列（search / dom の行一覧）**

- **`/`** — インクリメンタル絞り込み。**`Enter`** で検索モード終了（search では行上の **`Enter`** で URL を開く、または詳細ジャンプが可能なときはページ内一致へ移動）。
- **`:`** → **`nohlsearch`** — フィルタと検索ハイライトを解除。
- **`n`** / **`N`** — 結果行上の複数マッチ間を移動（1 行に複数 page ヒットがあるとき）。
- **`→`** / **`←`** — **search のみ:** タブが開いていれば **詳細一覧**、閉じていれば **`[history]`** / **`[bookmark]`** の **開き先**（詳細ヒットの有無は不問）。**`←`** で戻る。詳細・開き先の **`Esc`** は先に結果一覧へ戻る。
- **`Ctrl+←` / `Ctrl+→`** — ペイン内の列ストリップ移動（上記フォーカス節）。
- **dom のみ:** **`--normal`:** **`↑` / `↓`**（または **`j` / `k`**）で **ジャンプ可能な要素行**にフォーカスを移すと、**対象タブがハイライトノードへスクロール**（debounce）。**`--with`:** **`↑` / `↓`** でページスクロール；**`Alt+↑`/`↓`** で要素ハイライト。DOM path のない行はスキップ。

**共通キー（正）**

UI の一行ヒントは **`lib/features/side-picker/interaction/picker-headlines.ts`**（search/dom）と **`lib/features/bmxt-core/tabs-picker/headline.ts`**（tabs・モード別）。ショートカットを変えたらこの表も更新する。

| キー / 操作 | search / dom 行一覧 | タブピッカー（`tab -list | picker`） |
|-------------|-------------------|------------------------------|
| `j` / `k`, `↑` / `↓` | ハイライト移動；search **`--auto`**: 開き済みタブ行を移動時プレビュー | **`↑` / `↓`** のみ — ハイライト移動（`moveHi`）；**`--auto`**: 背面ウィンドウ内タブもアクティブ化 |
| `Ctrl+↑` / `Ctrl+↓` | **search のみ:** **開き済みタブ**の結果／詳細行のみジャンプ（アニメーションスクロール；**`--auto`** でプレビュー） | — |
| `Alt+↑` / `Alt+↓` | **search のみ、`--manual` page-active:** 背面タブをプレビュー（通常の **`↑`/`↓`** ハイライトは維持） | **`--manual` のみ:** 背面ウィンドウ内でハイライトタブをアクティブ化 |
| `/` | 検索モード（`@` で URL 部分一致） | 同左（可視行を絞る） |
| `/` 中の `Enter` | 検索終了（ハイライト確定） | 検索終了 |
| 通常時の `Enter` | search 結果: URL を開くまたは page ジャンプ；search 詳細: ページ内ジャンプ；search 開き先: 選択先へ開く | ハイライトタブをアクティブ化（列は開いたまま） |
| `:` → `nohlsearch` | フィルタ・ハイライト解除 | 検索ハイライト解除 |
| `n` / `N` | 結果行上の次／前マッチ | 次／前のマッチ行 |
| `→` / `←` | search: タブ開=詳細／閉+`[history]`/`[bookmark]`=開き先；dom: プロンプト行末で **詳細バー** | **ウィンドウ** / **タブグループ** 行: 閉じる／開く；**タブ行**: **←** で詳細バー、**→** でアクションメニュー |
| `Ctrl+←` / `Ctrl+→` | 列ストリップ（ターミナル ↔ 開列） | 同左 |
| `Esc` | プロンプトへ、または search 詳細／開き先 → 結果一覧 | `#` → `:` → `/` → バルク → プロンプト |
| `#` / `Tab` | — | マーク付け／複数選択 |
| `:` + バルク | — | `move`, `close`, `group`, `nw`, `nt`, `edit`（[タブピッカー](#tabs-tab-picker-ja)） |
| `Shift+↑` / `Shift+↓` | — | タブ行の `#` 範囲拡張 |
| `Ctrl+Shift+↑` / `Ctrl+Shift+↓` | — | ハイライト移動＋背面ウィンドウ内タブを強制アクティブ化 |
| 列を閉じる | `search -exit -list` / `dom -exit -list` | `tab -exit -list` |

**翻訳アシスト（プロンプト / nav typing）**

- **`translate -on`** でアシストのみ有効化（横並びエディタ列は開かない）。**`translate -off`** で無効化。nav typing 時はプロンプト下に **原文 / 訳 / 再訳** プレビュー。詳細は **[`translate`](translate.md#translate-ja)**。

**新しいサイド列ピッカーの追加**

1. `lib/features/side-picker/session/session-pickers.ts` の `PickerSlotId` とセッション状態にスロットを追加。
2. `lib/features/side-picker/wrappers/picker-slot-registry.tsx` にレンダラを登録（`PICKER_SLOT_ORDER` の順序）。
3. manifest に `<command> -list`（開く）と `<command> -exit -list`（閉じる）を追加（閉じる処理は `bmxt-shell.tsx` が実行；SW は案内のみ）。
4. `bmxt-shell.tsx` の起動処理と `bmxt-terminal.tsx` の `setSessionPickerSlot` を配線。
5. `PlainTextPickerBody` / `UrlListPickerWrapper` / `PickerListShell` を使う場合は `picker-headlines.ts` に headline 定数を追加。
6. tabs 相当の bulk サブモードが要る列は **`PlainPickerKeyboardExtensions`** を拡張し、reducer/実行は機能モジュール側に置く（`use-tab-picker-plain-extensions.ts` 参照）。

<a id="tabs-man-tabs-ja"></a>

### `tab` (subcommands)

- **`tab` 単体**は利用可能オプションを表示し、続けて **`tab `**（末尾スペース付き）へ入力を復元します。
- **`tab -list` / `tab -list -url`**：タブツリーをログにプレーン出力（**`RUN_CMD`**）。
- **`tab -list | picker` / `tab -list -url | picker`**：タブピッカー列を開く（`-url` で URL 行付き）。
- **`tab -exit -list`**：当該セッションのタブピッカー列を閉じます。
- **`tab -setting -page-active --auto | --manual`**：ハイライト移動時のタブプレビューを設定。**`--auto`**（既定）: ハイライト移動で背面ウィンドウ内のタブをアクティブ化。**`--manual`**: **Alt+↑↓**（または **Alt** 押下）時のみアクティブ化。**Enter** は従来どおりハイライトタブへジャンプしてウィンドウを前面化。設定は **`chrome.storage.local`** に保存。タブピッカー表示中はプロンプト下の **tabs** ステータス列に現在モードを表示。
- **`tab -nowurl`**：現在タブの URL を表示します。
- **`tab -moveurl <url>`**：該当 http(s) タブをアクティブにしウィンドウを前面化。一致がなければ新規タブで開く。プロンプト上で `tab -moveurl ` の直後に **Tab** を押すと、開いている http(s) タブの URL を補完候補として循環します。
- **`tab help`**：`tab` のマニュアル節を表示（第二コマンド候補メニューにも掲載）。

<a id="tabs-tab-picker-edit-ja"></a>

### タブピッカー `:edit`（ウィンドウ名・タブグループ）

`:edit` は **`tab -list | picker`** / **`tab -list -url | picker`** で開いたタブピッカー内でのみ使えます。**`:`** → **`edit`** → **`Enter`**（短縮別名なし。`Tab` で補完候補を循環し、対象がウィンドウ行またはタブグループ行のとき `edit` が候補に入る）。

**有効な対象**

- **ウィンドウ行 1 つ**、または **タブグループ行 1 つ**（Chrome の実グループ）。
- **タブ行**および **未グループのタブ**（グループ見出しなし）は対象外。
- ウィンドウ／グループ見出しに **`#`** を付けるか、**`#` なし**でその行をハイライトして確定（未マーク時はハイライト行が自動マーク）。

選択が不正（タブのみ、複数ウィンドウ／グループなど）のときはログに **`error:`** 行が出て edit モードは開きません。

**ウィンドウ — 表示名**

- **[EDIT] window name** を開く。保存済みのカスタム名、なければそのウィンドウの **アクティブタブタイトル** を初期値にする。
- **`Enter`** で **`chrome.storage.local`** に保存（ウィンドウごとの表示名。空文字でカスタム名を消し、一覧は Chrome 既定に戻る）。
- **`Esc`** でキャンセルし一覧へ戻る。

**タブグループ — メニュー → リネームまたは Chrome 操作**

- **[EDIT] operation menu** を **`↑`/`↓`** + **`Enter`** で操作:
  - **Rename** — タイトル欄。**`Enter`** で **`chrome.tabGroups.update`**。**`Esc`** でメニューへ戻る。
  - **Ungroup tabs** — **`Enter`** で即実行（`chrome.tabGroups.ungroup`）。
  - **Delete tab group** — **`Enter`** で即実行（グループ内タブを閉じる）。
- 成功後はマーク解除、edit 終了、行を再取得。

<a id="tabs-tab-picker-ja"></a>
<a id="tabs-tab-picker-impl-ja"></a>

### タブピッカー（`tab -list | picker` / `tab -list -url | picker`）

**ツリー構造**

- 行は階層表示: **`[ウィンドウ]`** → **`[タブグループ]`**（Chrome の実グループのみ）→ **タブ行**。**タブ行**にはページ URL から解決できる **ファビコン** を表示します。
- Chrome グループに属さないタブは **ウィンドウ行の直下**に並びます（「(グループなし)」見出し行はありません）。
- **初期状態はすべて展開**。**←** でハイライト中の **ウィンドウ** または **タブグループ** 行を閉じ、**→** で開きます。**タブ行**では **←** で詳細バーへ、**→** でアクションメニューを開きます。
- 開閉状態は **BMXt ウィンドウが開いている間** UI メモリに保持（ウィンドウを閉じると破棄 — [BMXt プロセスのライフサイクル](lifecycle.md#bmxt-process-lifecycle-ja)）。

**移動とバルク操作**

- 起動時は、直前にフォーカスしていた通常ブラウザウィンドウのアクティブタブ位置にハイライトを合わせます。
- `j`/`k`（または `↑`/`↓`）で移動、ピッカー内の `Tab` でハイライト中タブの `#` を付け外しします（複数選択可）。**Shift + `↑`/`↓`** で、ハイライトの移動に合わせて**連続したタブ行に `#` を一括付与**します（一覧上でアンカー行から現在行までの範囲）。**`#` が付いたタブは、同一ウィンドウ内では Chrome 本体のタブバー上でも複数選択（`chrome.tabs.highlight`）に合わせて表示**されます（BMXt を前面にしたまま操作できます）。
- **バルク操作の選択**: `:` を押してコマンドラインを開き、コマンドを入力して `Enter` で確定します。`Tab` でプレフィックスに一致する候補を循環補完できます。`#` が付いたタブがない場合、コマンド確定時にハイライト中のタブが自動的に `#` でマークされます。
  - タブ行: `move`（`m`）、`close`（`c`）、`group`（`g`）、`newwindow`（`nw`）
  - ウィンドウ行: `close`（`c`）、`newtab`（`nt`）、`edit`
  - グループ行: `move`（`m`）、`close`（`c`）、`newwindow`（`nw`）、`edit`
- `:` コマンドモードでは、コマンド未入力のまま `Tab` または `Enter` を押すと、現在の対象（タブ／ウィンドウ／グループ）に応じた利用可能コマンドを薄いプレースホルダーで表示します。
- **[MOVE]** の宛先はマーク種別で変わります:
  - **タブに `#`:** `↑`/`↓` で **タブ間の挿入スロット**（紫のギャップ線。タブ行そのものではない）を選び `Enter`。**タブ行**＝その直前、**グループ行**＝グループ先頭タブの直前（参加）、**ウィンドウ行**＝ウィンドウ末尾。スロットが **グループ内** なら参加、**未グループ** なら外れます。組み立て行は `#t:… \| move --window … [--before-tab …]` / `--group` / `--ungroup`。
  - **タブグループ行に `#`:** 宛先は **ウィンドウ／グループ見出し行のみ**（タブ間ギャップなし。↑/↓ は見出し間をスナップ）。**グループ見出し**＝そのグループ末尾へ追加、**ウィンドウ見出し**＝マークした Chrome タブグループを**単位移動**（`chrome.tabGroups.move` をグループごとに逐次）。組み立て行に **`--as-group <gid>…`** を付与（宛先 `--group` / `--ungroup` と併用不可）。
- **[CLOSE]** は `Enter` で `#` タブを一括で閉じます。**[GROUP]** は `↑`/`↓` でグループ選択後、`Enter` で `#` タブを追加します（**新しいグループ** を選ぶと名前・色パネルへ。**`Enter`** で作成確定、**`Esc`** でタブ一覧へ、**`Tab`** で名前↔色）。**[NEW WINDOW]** は `Enter` で実行；**グループ行マーク時**は組み立て行に **`--as-group <gid>…`** を付け、新規窓でもグループを維持します。**[NEW TAB]** は `Enter` で URL 入力パネルへ進みます。
- **アクションメニューの対象一覧:** 選択タブが Chrome タブグループに属する場合、連続する同一グループの直前に **グループ名ヘッダ**（グループ色アクセント付き）を表示し、その下にタブ行を並べます。**タブ行**のメニューには **スナップショット監視を開始** / **スナップショット監視を停止** があり、`snapshot -watch <tabId>` または `snapshot -unwatch <tabId>` を送ります。`:snapshot` は選んだタブごとの `snapshot -save <tabId>` を `;` でつないで送ります。
- **対話的 `group new`**（プロンプトで tabId なし）: **group-new** variant のタブピッカー列を開く — `Tab` でタブ選択、**`Enter`** で **[GROUP]** → 新しいグループ と同じ名前・色パネルへ、再度 **`Enter`** で作成。
- `/` でインクリメンタル検索（`@` 接頭で URL 部分一致）。絞り込み中は **フィルタ欄にキーボードフォーカスが残り**、一覧側に入力フォーカスが移らない。**`Esc`** の解除順は `#` 全解除 → `:` コマンドモード終了 → `/` 検索終了 → バルクサブモード終了 → **BMXt プロンプトへ**（列は開いたまま）。列を閉じるには **`tab -exit -list`**。
- バルクモードでない `Enter` は、ハイライト中タブをアクティブ化して対象ウィンドウを前面化します（ピッカーは維持）。


### タブピッカー — 実装（キー配信とリデューサ）

**入口:** **`TabsPickerWrapper`** → **`useTabPickerController`** → **`TabsUrlListPicker`**（`PickerListShell` + **`TabPickerRowList`** + bulk/edit パネル）。**`TabPickerOverlay`** は同一スタックの非推奨エイリアス。

- **ウィンドウキャプチャ**: **`usePlainPickerKeyboard`** が **`useWindowKeydownCapture`** で **↑/↓**（tabs ピッカーは矢印のみ、**`j`/`k` なし**）、`/`, `:`, `n`/`N`, **Enter** を拾います（リストクリック後など IME `textarea` 以外にフォーカスがあっても動作）。textarea の **`onInputKeyDown`** でも同じチェーンを実行します。
- **tabs 固有キー**: **`useTabPickerPlainExtensions`** が **`PlainPickerKeyboardExtensions`** を供給 — バルク時の縦移動、Shift 範囲、Ctrl+Shift プレビュー、段階 **`Esc`**, **`Tab`** / `#`, **`:`** バルクコマンド（`use-tab-picker-plain-extensions.ts` の `parsePickerCommand`、短縮例 `m` → `move`、**`edit`** はエイリアスなし）、tabs 向け **Enter** 意図（**新規グループ meta** の名前・色確定は window capture の **`onNormalEnter`** 経由）。配線は **`use-tab-picker-keyboard.ts`**。
- **リデューサ（TypeScript）**: 状態遷移は **`runTabsPickerReduce`**（`lib/features/bmxt-core/tabs-picker/reducer.ts`）。イベント／状態は **`kind: "moveHi"`** や **`visibleLen`** など **camelCase**。
- **Shift + 矢印**: **`moveHi` の直後に `selectRange`** を **`applyReducedStateSequence`** で **1 チェーン**にまとめています。同一ハンドラ内で `setState` を二度叩くと、2 回目が **古い `hi`** を見て範囲が正しく伸びないことがありました。
- **グループ単位 MOVE / NEW WINDOW**: **`markedKind === "group"`** のとき宛先ナビは **`move-dest-navigable.ts`**（見出しのみ）。スロット解決は **`resolve-move-insert-slot.ts`** の **`headerDestMode`**。組み立て行は **`build-picker-command-line.ts`** が **`--as-group`** を付与。Effect **`tabs_move`** / **`tabs_new_window`** は **`group_ids`** を受け **`moveTabGroupsAsUnits`**（`chrome.tabGroups.move` を逐次）を呼ぶ。コア構文: **`move_cmd.rs`** / **`new_window.rs`**。
- **`:edit` UI**: 対象判定・エラー文は **`lib/features/tabs/resolve-edit-entry.ts`**。パネルと Chrome／storage 副作用は **`use-tab-picker-edit.ts`**、**`controller/edit-actions.ts`**、**`extension-storage/window-display-names.ts`**（仕様は [タブピッカー `:edit`](#tabs-tab-picker-edit-ja)）。
- **ピッカー表示中のプロンプト**: **`lib/features/bmxt-window/bmxt-terminal.tsx`** でピッカー表示中はメイン textarea の **↑/↓/j/k をコマンド履歴に使わない**ようにし、ピッカーと競合しないようにしています。

<a id="url-lines-ja"></a>

### URL（行全体が `http` / `https` で始まる場合）

- `https://example.com` — 新規タブで開く  
- `https://example.com .` — 現在のタブ（前面ウィンドウのアクティブタブ）で開く  
- `https://example.com -nw` — 新しいウィンドウで開く  

