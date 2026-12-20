/**
 * EN: Prompt dialogue model (todo §37). A flow is a state machine that answers one question at a
 *     time; the prompt host (and later a GUI) only renders `DialogueAsk` and feeds `DialogueInput`
 *     back. Pure — no React, chrome or i18n imports.
 * JA: プロンプト対話のモデル（todo §37）。手順（flow）は 1 問ずつ答える状態機械で、プロンプト側
 *     （後の GUI も）は `DialogueAsk` を描き `DialogueInput` を返すだけ。React · chrome · i18n に依存しない。
 */

/** EN: A selectable answer. `key` is what the user types (e.g. "1"); `label` is shown. */
export type DialogueChoice = {
  key: string
  label: string
}

/**
 * EN: How a typed text answer is echoed to the log. `code` = long handshake / invite code
 *     (summarised, never logged in full); `none` = not echoed.
 * JA: 文字の回答をログにどう出すか。`code` は長いコード（要約のみ · 全文は記録しない）、`none` は出さない。
 */
export type DialogueEcho = "plain" | "code" | "none"

export type DialogueTextAsk = {
  kind: "text"
  /** EN: Short label for the prompt placeholder. */
  label: string
  echo: DialogueEcho
  /** EN: Empty for free text. */
  choices: readonly DialogueChoice[]
  /** EN: False on the first step (nothing to go back to). */
  canGoBack: boolean
}

/** EN: Password entry — rendered as a separate `type=password` field, never on the prompt line. */
export type DialogueSecretAsk = {
  kind: "secret"
  label: string
}

export type DialogueAsk = DialogueTextAsk | DialogueSecretAsk

export type DialogueInput =
  | { kind: "answer"; value: string }
  | { kind: "back" }
  | { kind: "cancel" }

/** EN: `ask === null` ends the dialogue. `ok` is false when it ended by cancel or error. */
export type DialogueTurn = {
  lines: string[]
  ask: DialogueAsk | null
  ok: boolean
}

export interface DialogueFlow {
  start(): Promise<DialogueTurn>
  reply(input: DialogueInput): Promise<DialogueTurn>
  /** EN: Drop any secret or code held between steps. Called on every end (finish, cancel, close). */
  dispose(): void
  /**
   * EN: Optional. The host passes a callback for turns the flow produces without an answer (e.g. a
   *     peer connected while a question is open); null detaches it. The host ignores pushes while
   *     a step is running.
   * JA: 任意。回答なしで手順が生む turn（質問中に相手が接続した等）を受け取る関数をホストが渡す。
   *     null で外す。手順の実行中に届いたものはホストが無視する。
   */
  setNotifier?(notify: ((turn: DialogueTurn) => void) | null): void
}

export function dialogueContinue(lines: string[], ask: DialogueAsk): DialogueTurn {
  return { lines, ask, ok: true }
}

export function dialogueDone(lines: string[]): DialogueTurn {
  return { lines, ask: null, ok: true }
}

export function dialogueFailed(lines: string[]): DialogueTurn {
  return { lines, ask: null, ok: false }
}
