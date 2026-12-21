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
2. **Write the adapter** (`SubPromptAdapter`): `label`, `sign`, `log`, `candidates` (help text
   localized), `idle`, `busy`, `secret`, `hint`, `secretHint`, `menuLabel`, `submitLine`,
   `submitSecret`, `cancel`, `leave`, optional `arrow` / `exitLeft`. Keep `candidates` stable
   (memoized) — a new array restarts the menu.
   アダプタを書く。`candidates` は参照を保つ（新しい配列はメニューを初期化する）。
3. **Render the frame** as the column's `commandFooter` of `PickerListShell`, passing the column's
   hidden textarea as `inputRef` and the line buffer as `line` / `onLineChange`.
   `PickerListShell` の `commandFooter` に枠を置き、列の隠し textarea を `inputRef` に渡す。
4. **i18n** EN + JA for the label, hints, menu label and every help key (skill `bmxt-i18n`).
5. **Tests**: Rust — every offered word is accepted by its step; Node — candidates decode
   fail-closed; fuzz — tokens are short ASCII and help keys exist.

## Frame rules (do not change per column) / 枠の決まり

- Enter submits only on trusted key presses; Tab / Shift+Tab fill and cycle, never submit.
- No history. The masked field (`SecretPromptInput`) keeps its value in the DOM node only.
- Esc / Ctrl+C: cancel an open question → clear the line → leave the column (Esc on an empty idle line).
- ↑↓ go to the adapter (`arrow`) only on an idle line; ← on an empty line goes to `exitLeft`.
- Every adapter string is rendered as React text (no HTML).
