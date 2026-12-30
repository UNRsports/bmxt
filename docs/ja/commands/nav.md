# nav

<a id="nav-mode-ja"></a>

### Nav モード（`nav -enter` / path ops）

**`nav` には二系統ある:**

| 系統 | 用途 | 主な利用者 |
|------|------|------------|
| **`nav -enter`** | ページ上の **疑似カーソル HUD**（空間スナップ / 自由移動 / Enter クリック） | 拡張または CLI Interactive のキーループ |
| **`nav -click\|-move\|-type --tab … --path … [--device …]`** | ワンショット path → 要素 → 操作（座標はページ内完結 · **HUD なし**） | 拡張プロンプト · CLI `exec` · **MCP** |
| **`nav -scroll --tab … --up\|--down [--selector …] [--device …]`** | ページ領域のワンショットスクロール（HUD なし · 承認待ちなし） | 拡張プロンプト · CLI `exec` · **MCP** |

**先にインベントリ:** path は **`dom -list --paths`** で取得する（遠隔一覧は既定で path 付き。遅延ロードは任意の **`--scroll-scan`**）。その後に離散 **`nav`** で操作する。座標をコマンドトークンにはしない。

#### Interactive HUD（`nav -enter`）

**Nav モード**は、**直前にフォーカスした通常ウィンドウのアクティブタブ**上に **仮想ポインタのオーバーレイ**を出し、キーで操作します（タブ解決は **`dom -list`** と同系）。横並びのピッカー列ではなく、BMXt ウィンドウ UI 内の状態と、プロンプト下の **tmux 風ステータス帯**（**`nav`**・**ON/OFF**・対象タブ名）で状態を示します。

**コマンド（第二トークン必須）**

| 入力 | 動作 |
|------|------|
| 単独 `nav` + **Enter** | 利用案内を表示し、プロンプトを **`nav `** に復元（continuation）。 |
| **`nav -enter`** | 当該セッションペインで nav を **起動（armed）**。宣言済みの必須 https **`host_permissions`** を使う（`dom -list` と同系）。この時点ではページ上にオーバーレイは出ない。**Interactive のみ** — NonInteractive / MCP はキーループを拒否する。 |
| **`nav -enter --device <id> --tab <tabId>`** | **リモート nav**（拡張）: 同じ HUD を **Family ピアのタブ** に対して [BMXT-WIRE/2](../spec/bmxt-wire.md#6-リモート-nav最初の-l5-利用者) で起動。入力はこのプロンプトに留まり（`translate -on` なら Chrome の Translator がここで書き換え）、確定したテキストだけを相手へ送る。確定の途中で相手が切れても入力モードは閉じない。再接続後にもう一度確定すると同じテキストを再送し、二重には反映されない。overlay メニュー・テキスト選択はリモートでは使えない。相手側は `sync -remote-nav --off` で拒否できる。候補メニューは引数を順に案内する: `nav -enter` の後に `--device` / `--tab`、続いてリモート nav を受け付ける接続中ピア、さらにそのピアの https タブ（タイトル＋URL）。タブ ID はブラウザセッション内でのみ一意なので、成功ログに相手タブのタイトルと URL を表示し、同じデバイス＋タブで前回 `nav -enter` したときから URL（`#` 以降は無視）が変わっていれば警告する（相手ブラウザ再起動後に履歴から呼び出した場合など）。タイトルは見分けるための目印で、比較には使わない。閉じられた／存在しないタブ ID は「見つからない」と表示する。 |
| **`nav -exit`** | nav を **完全終了**（タブごとの位置記憶を消し、オーバーレイを除去）。オーバーレイがまだ **ON** のときはエラー — 先に **Alt** で **OFF** にする。 |

#### 離散 path ops（MCP / ワンショット）

| 入力 | 動作 |
|------|------|
| **`nav -click --tab <id> --path <dotted> [--device <id>]`** | path 解決 → 表示領域へスクロール → click |
| **`nav -move --tab <id> --path <dotted> [--device <id>]`** | path 解決 → 表示領域へスクロール（click なし） |
| **`nav -type --tab <id> --path <dotted> --text <…> [--device <id>]`** | path 解決 → 編集可能要素へ入力 |
| **`nav -scroll --tab <id> --up\|--down [--selector <selector>] [--step <vh>] [--device <id>]`** | スクロール領域を動かす。`--selector` があればその要素か最も近いスクロール可能な祖先。無ければ主要な領域（内側の overflow が最大のスクローラ、なければ文書）。`--step` の既定は **100** vh（1–200）。位置・上限・端に着いたか・対象を返す。peer は `nav_control` の **`scroll`**（feature `nav_scroll`）で、承認待ちにはしない（`policyPassive`）。CLI では `--device <id>` が必須。 |

peer の path 操作は `nav_control` の **`click_path` / `move_path` / `type_path`**（オーバーレイなし）。長い行は MCP では **`bmxt_run`** を優先。

**`nav -enter` 後 — Alt でオーバーレイ ON/OFF**

- **BMXt ウィンドウがアクティブ**で、当該ペインの **ターミナル**または**詳細バー**にフォーカスがあるとき。**Ctrl+← / Ctrl+→** で **tabs / search / dom** ピッカー列に移ると、nav のキーは無効（ピッカー操作に戻る）。
- **Alt** のたびにオーバーレイを **ON** / **OFF** 切替（**nav 詳細バー**から、または armed 中のプロンプトから）。
- **ON:** 対象タブにオーバーレイを注入・更新。カーソルは毎回 **ビューポート中央**から開始（OS のマウス位置ではない）。オーバーレイ **ON** 中は **キーボードフォーカスを nav 詳細バーに固定**（今後の詳細バー操作追加を想定）。**↑ / ↓ / ← / →** は操作可能要素間の **空間スナップ**。**Shift+↑ / ↓ / ← / →** は **12px** 刻みの自由移動（`NAV_ARROW_STEP_PX`、`lib/features/nav/nav-config.ts`）。自由移動後に **Shift を離す**と、現在ポインタ位置で候補を **再スキャン**し、旧スナップ位置へ戻らない。**Enter** でカーソル下を activate、または編集可能要素なら **typing モード**へ（下記）。
- **OFF:** 当該タブのオーバーレイを除去。nav は **armed** のまま **`nav -exit`** まで継続。フォーカスは **nav 詳細バー**に残る。

**オーバーレイ ON 時のキー（nav 詳細バーにフォーカス）**

| キー | 動作 |
|------|------|
| **↑ / ↓ / ← / →** | その方向の次の操作可能要素へジャンプ（空間スナップ。必要に応じビューポート自動スクロール） |
| **Shift+↑ / ↓ / ← / →** | ポインタを **12px** 自由移動（ステップごとの候補再収集なし）。**Shift 解放**で現在位置の最近傍ターゲットを再スキャン・ハイライト |
| **/** | **属性インクリメンタルジャンプ**開始（リンクテキスト / `alt` / URL パス / accessible name の断片で絞込。下記） |
| **Enter** | 解決済みターゲットを activate（リンク・ボタンは `click()` 1 回。編集可能なら **typing モード**） |
| **Ctrl**（タップ） | カーソル位置に **コンテキストメニュー**を表示 |
| **Alt**（タップ） | オーバーレイ **OFF**（**typing** 中は無視） |

**ON** 中は **←** で詳細バーからプロンプトへ抜けない（矢印はページカーソル用）。**Tab** / 上下でのバー循環も停止。**typing モード**中のみ一時的にプロンプトへフォーカスし、終了後は nav 詳細バーへ戻る。

**対象の同定（探索 → 再利用）**

- オーバーレイ **ON** 中、カーソル横に **`link:/docs`** や **`button-like:Save`** のような短い HUD、ステータス帯にも同じ **`kind:key`** を表示。
- 分類はヒューリスティック（`link` / `button-like` / `editable` / `media` / `maybe-interactive` / `inert`）。内側の span でも親の `<a>` / button を実ターゲットとして解決。
- **成功した activate** の識別キーを **ページ origin** 単位で学習（`chrome.storage.local` の **`bmxt_nav_learned_targets_v1`**）。以降の **`/`** ジャンプで馴染みのキーを優先。0 件一致や activate 失敗のキーは削除。

**インクリメンタルジャンプ（`/`）**

| キー | 動作 |
|------|------|
| **/** | ジャンプモードへ（オーバーレイは **ON** のまま。ステータスは **`jump`**） |
| 文字入力 / IME | **詳細バー**の検索欄で候補を絞込（日本語 IME の変換に対応） |
| **↑ / ↓** | 一致候補を循環 |
| **Enter** | ハイライト中の候補を activate（IME 変換中は無視） |
| **Esc** | ジャンプ解除（オーバーレイは **ON** のまま） |

Vimium 型の全画面ヒント撒きではない。**指して同定 → 属性で再到達**が目的。

**コンテキストメニュー**（**Ctrl**）: **↑ / ↓** で項目選択、**Enter** で実行、**← / →** でブラウザ **戻る** / **進む**、**Ctrl** または **Esc** で閉じる。

| 項目 | 動作 |
|------|------|
| テキスト選択 | **↑ / ↓**（または **Shift+矢印** の自由移動）で移動、**Enter** で **開始**、再度移動して **Enter** で **終了** → 範囲選択後 **コピー** 行 |
| カーソル下の画像を保存 | ポインタ下の画像をダウンロード（http(s) URL） |
| ページを再読み込み | 対象タブを再読み込み |

テキスト選択後は **コピー** + **Enter** でクリップボードへ。**Esc** で選択解除（コピーメニュー表示中も同様）。

**typing モード**（編集可能要素で **Enter** 後）: BMXt プロンプトにヒント表示。入力はページ側フィールドへ反映。**Alt 長押し**（約 500ms）で **確定**、**Esc 長押し**で **取消**（元の値に戻す）。複数行フィールドは **Shift+Enter** で改行可。typing 中の短い **Alt** はオーバーレイ切替にならない。

**`translate -on`** 中は typing でもプロンプト下に **原文 → 訳 → 再訳** の往復プレビューが出ます（文の終わりは `。` `.` `!` `?` `！` `？` など）。**Alt 長押し**確定では生の入力ではなく、保存ペアの **訳（target 言語）** をブロックから組み立てて送ります（**`--ja-en`** は英語、**`--en-ja`** は日本語。詳細は **[`translate`](translate.md#translate-ja)**）。

プロンプト下のステータス帯は **`nav`**・**ON/OFF**・**jump**・**typing**・**menu**・**sel-start** / **sel-end**・**copy** などと、対象タブ名・**`kind:key`**・短いエラーを表示。**`debugger`** 権限 / CDP AOM は使わない。

**armed 中のタブ切替**

- 通常ウィンドウでアクティブタブを変えても **armed は維持**。新タブにオーバーレイを再作成。**タブごとに位置を記憶**し、戻ったタブでは最後の位置を復元。**Alt で ON** したときはそのタブでは毎回 **中央**から開始。

**ページと権限**

- **scriptable な https** のみ（平文 **http://**・`chrome://`・ウェブストア・`chrome-extension://` 等は拒否）。注入失敗時はステータス帯に短い理由（例: **`site access denied`**）。
- 拡張のインストール／再読み込み後は、開いている **https** タブへ **`onInstalled` 再注入** / **`ensurePageContentScript`** で WXT **コンテンツスクリプト**（`entrypoints/bmxt-nav-overlay.content/`）を載せる（**対象ページの再読み込みは不要**）。未注入時は **`chrome.scripting.executeScript`** にフォールバック。

**実装**

- **`lib/features/nav/`** — プロンプト解析、ステータス帯、セッションフック（`useNavMode`）、注入スニペット、SW ランナー（`run-nav-inject.ts`）。
- **`lib/features/bmxt-window/bmxt-shell.tsx`** — **`nav -enter` / `nav -exit`** を `RUN_CMD` より前に処理。詳細バーフォーカス制御と接続。
- **`lib/features/bmxt-window/shell/usePaneFocusController.ts`** / **`use-detail-bar-keyboard.ts`** — オーバーレイ **ON** 中は **nav** 詳細バーにフォーカス固定。**Alt** で切替。
- **`entrypoints/background/index.ts`** — `NAV_CONTROL` メッセージで対象タブへ注入。
- **`entrypoints/bmxt-nav-overlay.content/`** — https ページ上のリスナー。

