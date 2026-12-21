/**
 * EN: Sub-prompt adapter spec (todo §38.P). A picker column that wants its own prompt (log, input
 *     line, candidate menu, masked field) renders `SubPromptPane` with one adapter. The adapter is
 *     the only part that knows the commands: what the label says, which words are offered, and
 *     what a submitted line does. Template: `shared/manifest/templates/picker-subprompt-adapter.steps.md`.
 * JA: サブプロンプトのアダプタ仕様（todo §38.P）。列に専用のプロンプト（ログ · 入力行 · 候補メニュー ·
 *     伏せ字欄）を持たせるときは、アダプタ 1 つを渡して `SubPromptPane` を描く。コマンドを知るのは
 *     アダプタだけ（ラベル · 候補 · 送信した行の意味）。
 */

import type { SubPromptCandidate, SubPromptLogLine } from "./subprompt-model.ts"

export type SubPromptArrow = "up" | "down"

export type SubPromptAdapter = {
  /** EN: Text before the prompt sign, e.g. `hold` (already localized). */
  label: string
  /** EN: Prompt sign after the label. The approval sign belongs to the main prompt only. */
  sign: string
  /** EN: Log above the line (the column's content, echoes, answers). Plain text only. */
  log: readonly SubPromptLogLine[]
  /** EN: Accessible name of the log. */
  logLabel: string
  /** EN: Words for the candidate menu at this step; empty hides the menu. */
  candidates: readonly SubPromptCandidate[]
  /** EN: No question is open (Esc on an empty line leaves the column). */
  idle: boolean
  /** EN: A step is running; input is ignored until it ends. */
  busy: boolean
  /** EN: The next input is a password: a masked field replaces the line. */
  secret: boolean
  /** EN: Draw the typed text in bold (e.g. a code the person copies from the log). */
  emphasizeInput?: boolean
  /** EN: Key hint under the line. */
  hint: string
  /** EN: Accessible name of the candidate menu. */
  menuLabel: string
  /** EN: Placeholder hint of the masked field. */
  secretHint: string
  /** EN: Enter (trusted key presses only). The frame clears the line afterwards. */
  submitLine: (text: string) => void
  /** EN: Enter on the masked field with a non-empty value (the value is never stored). */
  submitSecret: (value: string) => void
  /** EN: Esc / Ctrl+C while a question is open, or Enter on an empty masked field. */
  cancel: () => void
  /** EN: Esc on an empty idle line. */
  leave: () => void
  /** EN: ↑ / ↓ on an idle line (e.g. choose a row of the column). */
  arrow?: (direction: SubPromptArrow) => void
  /** EN: ← on an empty line (e.g. move to the detail bar). */
  exitLeft?: () => void
}
