/**
 * EN: Per-session state of the approval picker column (todo §38.L). Display and input only; the
 *     prompt state is Rust's opaque string. Never persisted (a reload drops every hold anyway).
 * JA: 承認 picker 列のセッション単位の状態（todo §38.L）。表示と入力だけで、プロンプトの状態は
 *     Rust の不透明な文字列。保存しない（再読み込みで保留はすべて破棄される）。
 */

import type { HoldPromptLine } from "./hold-prompt.ts"

/** EN: Transcript lines kept in the column (older lines drop off). */
export const HOLD_PICKER_TRANSCRIPT_MAX = 40

export const HOLD_PROMPT_IDLE_ASK = "security.holdPrompt.ask.command"

export type HoldPickerState = {
  /** EN: Highlighted request (index into the held view). */
  hi: number
  buffer: string
  promptState: string
  ask: string
  /** EN: The prompt asks for a password: a masked field replaces the line (value never kept here). */
  secret: boolean
  transcript: readonly HoldPromptLine[]
  busy: boolean
}

export function initialHoldPickerState(): HoldPickerState {
  return {
    hi: 0,
    buffer: "",
    promptState: "",
    ask: HOLD_PROMPT_IDLE_ASK,
    secret: false,
    transcript: [],
    busy: false
  }
}

export function appendHoldTranscript(
  prev: readonly HoldPromptLine[],
  lines: readonly HoldPromptLine[]
): readonly HoldPromptLine[] {
  if (lines.length === 0) {
    return prev
  }
  const next = [...prev, ...lines]
  if (next.length <= HOLD_PICKER_TRANSCRIPT_MAX) {
    return next
  }
  return next.slice(next.length - HOLD_PICKER_TRANSCRIPT_MAX)
}

/** EN: The idle prompt asks for a command; any other ask means a question is in progress. */
export function holdPromptIdle(state: HoldPickerState): boolean {
  return state.ask === HOLD_PROMPT_IDLE_ASK
}
