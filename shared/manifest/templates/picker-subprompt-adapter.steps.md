# Picker sub-prompt adapter (todo §38.P)

Give a picker column its own prompt — log, input line with caret, candidate menu, masked field —
drawn like the main prompt. The frame is generic; one adapter per column supplies the meaning.

picker 列に専用のプロンプト（ログ · キャレット付き入力行 · 候補メニュー · 伏せ字欄）を持たせる。
枠は共通で、意味は列ごとのアダプタ 1 つが決める。

## Parts / 構成

| Part | File | Knows commands? |
|------|------|-----------------|
| Frame (picker 枠) | `shared/lib/features/side-picker/subprompt/SubPromptPane.tsx` | No |
| Frame model (pure) | `shared/lib/features/side-picker/subprompt/subprompt-model.ts` | No |
| Adapter spec (template) | `shared/lib/features/side-picker/subprompt/subprompt-adapter.ts` | — |
| Reference adapter | `shared/lib/features/security/hold-picker/hold-subprompt-adapter.ts` | Yes (approval column) |

## Steps / 手順

1. **Decide the words in Rust.** The step machine that interprets a line also returns the
   candidate words for its current state (`token` + i18n help key). Never offer secrets or
   values the person must read and type (codes, passwords).
   行の意味を決める Rust の段が、その段の候補（`token` と説明の i18n キー）も返す。秘密や、人が読んで
   打つべき値（符号 · パスワード）は候補にしない。
2. **Write the adapter** (`SubPromptAdapter`): `label`, `sign`, `log`, `logLabel`, `candidates`
   (help text localized), `idle`, `busy`, `secret`, `hint`, `secretHint`, `menuLabel`,
   `submitLine`, `submitSecret`, `cancel`, `leave`, optional `arrow` / `exitLeft`. The column's
   content (rows, details) goes into `log` as plain lines — no cards or list rows. Keep
   `candidates` stable (memoized) — a new array restarts the menu.
   アダプタを書く。列の中身（一覧 · 詳細）も `log` の素の行にする（カード · 一覧の行は使わない）。
   `candidates` は参照を保つ（新しい配列はメニューを初期化する）。
3. **Render the frame** as the whole column body under the head line and the column's hidden
   textarea (passed as `inputRef`, line buffer as `line` / `onLineChange`). The frame is one
   terminal scroll: log, prompt line, candidate menu, key hint (reference: `hold-picker-wrapper.tsx`).
   見出しと隠し textarea の下に、枠を列の本体として置く。枠は 1 つの端末のスクロール（ログ → 入力行 →
   候補 → キー案内）。
4. **i18n** EN + JA for the label, hints, menu label and every help key (skill `bmxt-i18n`).
5. **Tests**: Rust — every offered word is accepted by its step; Node — candidates decode
   fail-closed; fuzz — tokens are short ASCII and help keys exist.

## Frame rules (do not change per column) / 枠の決まり

- Candidate menu keys follow the main prompt (`menuKey` in `subprompt-model.ts`): ↓ / Tab next,
  ↑ previous (closes on the first item), Shift+Tab previous, Esc closes; a closed menu stays
  closed until Tab, a new question or a submit. Enter puts the highlighted word on the line
  (closing the menu); Enter again — or Enter on a line that already is the word — submits.
- Enter submits only on trusted key presses. No history. The masked field (`SecretPromptInput`)
  keeps its value in the DOM node only.
- Esc / Ctrl+C with the menu closed: cancel an open question → clear the line → leave the column
  (Esc on an empty idle line).
- ↑↓ with the menu closed go to the adapter (`arrow`) on an idle line; ← on an empty line goes to
  `exitLeft`.
- Focus: a key pressed while the column is active returns focus to the hidden textarea before the
  key is delivered; a mouse-up without a text selection does the same. Modifier keys alone never
  move focus, and Ctrl/Cmd+C with text selected in the column is left to the browser (copy).
  A press on log / prompt text of the focused column does not move focus (drag-select works).
- The whole menu is kept inside the column: the scroll follows the menu (and typing) to the bottom.
  When the menu closes, a blank of its peak height stays under the prompt so the log does not drop
  back; scrolling up releases it.
- Every adapter string is rendered as React text (no HTML).
