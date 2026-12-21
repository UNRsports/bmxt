/**
 * EN: `password` command dialogues (todo §37 / §38.K-3). The steps, the reading of answers and the
 *     choice of every message are Rust (`bmxt_vault::password_dialogue`). This side holds the typed
 *     secrets between steps (only when Rust says `hold`, dropped on `forget` / `dispose`), keeps
 *     the opaque state string, and renders lines through the injected `text`. No chrome / WASM /
 *     i18n imports, so Node tests drive it with the real WASM step and fake storage.
 * JA: `password` コマンドの対話（todo §37 / §38.K-3）。手順 · 回答の解釈 · 文言の選択はすべて Rust
 *     （`bmxt_vault::password_dialogue`）。ここは入力された秘密を手順の間だけ持ち（Rust の `hold` のときだけ。
 *     `forget` · `dispose` で捨てる）、不透明な状態文字列を保ち、注入された `text` で行を描く。
 */

import {
  dialogueContinue,
  dialogueDone,
  dialogueFailed,
  type DialogueAsk,
  type DialogueFlow,
  type DialogueInput,
  type DialogueTurn
} from "../../prompt-dialogue/dialogue-types.ts"

/** EN: Translate one `security.*` key (unknown keys come back unchanged). */
export type PasswordDialogueText = (key: string, params: Record<string, string>) => string

export type PasswordDialogueSecrets = { answer: string; heldCurrent: string; heldFirst: string }

/** EN: Runs one Rust step (read storage, call WASM, execute vault effects) and returns its raw reply. */
export type PasswordDialogueStep = (
  stateJson: string,
  eventJson: string,
  secrets: PasswordDialogueSecrets
) => Promise<string>

export type PasswordDialogueHost = {
  text: PasswordDialogueText
  step: PasswordDialogueStep
}

type RenderedTurn = { turn: DialogueTurn; state: string }

/** EN: Nested lines are rendered one level deep (Rust never nests further). */
const MAX_LINE_DEPTH = 2

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function remainingParams(remainingMs: number): Record<string, string> {
  const total = Math.max(0, Math.ceil(remainingMs / 1000))
  return { minutes: String(Math.floor(total / 60)), seconds: String(total % 60).padStart(2, "0") }
}

class PasswordDialogue implements DialogueFlow {
  private state = ""
  private heldCurrent = ""
  private heldFirst = ""
  private readonly startEvent: string
  private readonly host: PasswordDialogueHost

  constructor(op: string, minutes: string, host: PasswordDialogueHost) {
    this.startEvent = JSON.stringify({ kind: "start", op, minutes })
    this.host = host
  }

  async start(): Promise<DialogueTurn> {
    return this.run(this.startEvent, "")
  }

  async reply(input: DialogueInput): Promise<DialogueTurn> {
    if (input.kind === "answer") {
      return this.run(JSON.stringify({ kind: "answer" }), input.value)
    }
    return this.run(JSON.stringify({ kind: "cancel" }), "")
  }

  dispose(): void {
    this.forget()
    this.state = ""
  }

  private forget(): void {
    this.heldCurrent = ""
    this.heldFirst = ""
  }

  private async run(eventJson: string, answer: string): Promise<DialogueTurn> {
    let raw: string
    try {
      raw = await this.host.step(this.state, eventJson, {
        answer,
        heldCurrent: this.heldCurrent,
        heldFirst: this.heldFirst
      })
    } catch {
      this.dispose()
      return dialogueFailed([this.host.text("security.vault.error.generic", { code: "host" })])
    }
    const rendered = this.decode(raw, answer)
    if (rendered === null) {
      this.dispose()
      return dialogueFailed([this.host.text("security.vault.error.generic", { code: "bad_reply" })])
    }
    this.state = rendered.state
    if (rendered.turn.ask === null) {
      this.forget()
    }
    return rendered.turn
  }

  private decode(raw: string, answer: string): RenderedTurn | null {
    let reply: unknown
    try {
      reply = JSON.parse(raw)
    } catch {
      return null
    }
    if (!isObject(reply) || typeof reply.state !== "string" || !isObject(reply.turn) || !Array.isArray(reply.effects)) {
      return null
    }
    for (const effect of reply.effects) {
      if (!isObject(effect)) {
        return null
      }
      if (effect.kind === "hold") {
        if (effect.slot === "current") {
          this.heldCurrent = answer
        } else if (effect.slot === "first") {
          this.heldFirst = answer
        } else {
          return null
        }
      } else if (effect.kind === "forget") {
        this.forget()
      }
    }
    const turn = reply.turn
    if (!Array.isArray(turn.lines)) {
      return null
    }
    const lines: string[] = []
    for (const line of turn.lines) {
      const text = this.renderLine(line, 0)
      if (text === null) {
        return null
      }
      lines.push(text)
    }
    switch (turn.outcome) {
      case "continue": {
        const ask = this.renderAsk(turn.ask)
        if (ask === null) {
          return null
        }
        return { turn: dialogueContinue(lines, ask), state: reply.state }
      }
      case "done":
        return { turn: dialogueDone(lines), state: reply.state }
      case "failed":
        return { turn: dialogueFailed(lines), state: reply.state }
      default:
        return null
    }
  }

  private renderLine(line: unknown, depth: number): string | null {
    if (!isObject(line) || typeof line.key !== "string" || depth >= MAX_LINE_DEPTH) {
      return null
    }
    const params: Record<string, string> = {}
    if (isObject(line.params)) {
      for (const [name, value] of Object.entries(line.params)) {
        if (typeof value === "string") {
          params[name] = value
          continue
        }
        const nested = this.renderLine(value, depth + 1)
        if (nested === null) {
          return null
        }
        params[name] = nested
      }
    }
    if (typeof line.remainingMs === "number" && Number.isFinite(line.remainingMs)) {
      Object.assign(params, remainingParams(line.remainingMs))
    }
    const text = this.host.text(line.key, params)
    return line.bullet === true ? `  - ${text}` : text
  }

  private renderAsk(ask: unknown): DialogueAsk | null {
    if (!isObject(ask) || typeof ask.label !== "string") {
      return null
    }
    const label = this.host.text(ask.label, {})
    if (ask.kind === "secret") {
      return { kind: "secret", label }
    }
    if (ask.kind === "confirm") {
      return { kind: "text", label, echo: "plain", choices: [], canGoBack: false }
    }
    return null
  }
}

/**
 * EN: Dialogue for `password -<op> [minutes]`. Whether the op / minutes are valid is checked by the
 *     caller with Rust (`password_dialogue_accepts`) before this is built.
 * JA: `password -<op> [分]` の対話。op · 分の妥当性は呼び出し側が Rust（`password_dialogue_accepts`）で先に確かめる。
 */
export function createPasswordDialogue(op: string, minutes: string, host: PasswordDialogueHost): DialogueFlow {
  return new PasswordDialogue(op, minutes, host)
}
