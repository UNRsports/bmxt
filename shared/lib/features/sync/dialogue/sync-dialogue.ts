/**
 * EN: `sync -setup` / `sync -connect <id>` as prompt dialogues (todo §37 / §38.K-4). The steps, the
 *     reading of answers / pasted codes / ticket files and the choice of every message are Rust
 *     (`bmxt_sync::dialogue`). This side keeps the opaque state string, runs the call Rust asks for
 *     (sync service, clipboard, file, password sub-dialogue) and feeds the result back, executes
 *     effects by `kind`, and renders lines through the injected `text`. No chrome / WASM / i18n
 *     imports, so Node tests drive it with the product WASM step and fake services.
 * JA: `sync -setup` / `sync -connect <id>` のプロンプト対話（todo §37 / §38.K-4）。手順 · 回答や
 *     貼り付けたコード · チケットファイルの解釈 · 文言の選択はすべて Rust（`bmxt_sync::dialogue`）。
 *     ここは不透明な状態文字列を保ち、Rust が求める呼び出し（同期サービス · クリップボード ·
 *     ファイル · パスワードの子対話）を実行して結果を戻し、効果を `kind` で実行し、注入された `text`
 *     で行を描く。
 */

import type { PickedTextFile } from "../../prompt-dialogue/pick-text-file.ts"
import {
  dialogueContinue,
  dialogueDone,
  dialogueFailed,
  type DialogueAsk,
  type DialogueFlow,
  type DialogueInput,
  type DialogueTurn
} from "../../prompt-dialogue/dialogue-types.ts"

export type SyncDialogueMode = { kind: "setup" } | { kind: "connect"; deviceId: string }

export type SyncStepResult = { ok: boolean; lines: string[] }

export type SyncConnectStepResult = SyncStepResult & {
  alreadyConnected: boolean
  session: { role: "offer" | "answer"; peerDeviceId: string | null; peerDisplayName: string } | null
}

export type SyncOutboundFileKind = "invite" | "offer" | "answer"

/** EN: Saved ticket file name, or null when nothing could be saved. */
export type SyncSaveResult = { savedName: string | null }

export type SyncDialogueServices = {
  /** EN: One Rust step: read the vault storage, call WASM, return its raw reply. */
  step: (stateJson: string, eventJson: string) => Promise<string>
  hasFamily: () => Promise<boolean>
  /** EN: `pair("")` — issue an invite into the outbound pending. */
  createInvite: () => Promise<SyncStepResult>
  /** EN: `pair(code)` — stage the invite until the password is entered. */
  stageInvite: (code: string) => Promise<SyncStepResult & { pendingPassword: boolean }>
  createOffer: () => Promise<SyncStepResult>
  /** EN: `peerDeviceId` is the offerer when known (used to wait for the connection). */
  createAnswer: (offer: string) => Promise<SyncStepResult & { peerDeviceId: string | null }>
  /** EN: `spent` = the answer was already used (restart on both sides). */
  acceptAnswer: (answer: string) => Promise<SyncStepResult & { spent: boolean }>
  connect: (deviceId: string) => Promise<SyncConnectStepResult>
  waitConnected: (peerDeviceId: string) => Promise<boolean>
  clearPending: () => void
  copyOutbound: () => Promise<SyncStepResult>
  saveOutboundFile: (kind: SyncOutboundFileKind) => SyncSaveResult
  pickTextFile: () => Promise<PickedTextFile>
  /** EN: Null when the password dialogue cannot be built. */
  passwordFlow: (op: string) => DialogueFlow | null
  setActive: (active: boolean) => void
}

/** EN: Translate one key of namespace `ns` (unknown keys come back unchanged). */
export type SyncDialogueText = (ns: "cmd" | "security", key: string, params: Record<string, string>) => string

type Reply = { state: string; turn: unknown; call: unknown; effects: unknown }

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function stringField(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key]
  return typeof value === "string" ? value : null
}

function stringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isObject(value)) {
    return out
  }
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") {
      out[key] = entry
    }
  }
  return out
}

function parseReply(raw: string): Reply | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return null
  }
  if (!isObject(parsed) || !isObject(parsed.state)) {
    return null
  }
  return { state: JSON.stringify(parsed.state), turn: parsed.turn, call: parsed.call, effects: parsed.effects }
}

function normalizeAnswer(raw: string): string {
  return raw.trim().toLowerCase()
}

class SyncDialogue implements DialogueFlow {
  private state = ""
  private sub: DialogueFlow | null = null
  private lastAsk: DialogueAsk | null = null
  private notify: ((turn: DialogueTurn) => void) | null = null
  private disposed = false
  /** EN: Steps run one at a time (a late "connected" waits for the reply in progress). */
  private queue: Promise<unknown> = Promise.resolve()

  private readonly startEvent: string
  private readonly svc: SyncDialogueServices
  private readonly text: SyncDialogueText

  constructor(mode: SyncDialogueMode, svc: SyncDialogueServices, text: SyncDialogueText) {
    this.startEvent = JSON.stringify(
      mode.kind === "connect"
        ? { kind: "start", mode: "connect", deviceId: mode.deviceId }
        : { kind: "start", mode: "setup" }
    )
    this.svc = svc
    this.text = text
  }

  setNotifier(notify: ((turn: DialogueTurn) => void) | null): void {
    this.notify = notify
  }

  start(): Promise<DialogueTurn> {
    return this.enqueue(async () => this.orFailed(await this.run(this.startEvent)))
  }

  reply(input: DialogueInput): Promise<DialogueTurn> {
    return this.enqueue(async () => {
      const sub = this.sub
      if (sub !== null) {
        return this.orFailed(await this.replySub(sub, input))
      }
      return this.orFailed(await this.run(JSON.stringify(this.eventFor(input))))
    })
  }

  dispose(): void {
    this.disposed = true
    const sub = this.sub
    this.sub = null
    if (sub !== null) {
      sub.dispose()
    }
    this.state = ""
    this.lastAsk = null
    this.notify = null
    this.svc.clearPending()
    this.svc.setActive(false)
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  private orFailed(turn: DialogueTurn | null): DialogueTurn {
    return turn ?? dialogueFailed([])
  }

  /** EN: A typed choice label is sent as its key (the label is what this side displayed). */
  private eventFor(input: DialogueInput): Record<string, unknown> {
    if (input.kind !== "answer") {
      return { kind: input.kind }
    }
    const ask = this.lastAsk
    if (ask !== null && ask.kind === "text") {
      const typed = normalizeAnswer(input.value)
      for (const choice of ask.choices) {
        if (typed.length > 0 && normalizeAnswer(choice.label) === typed) {
          return { kind: "answer", value: choice.key }
        }
      }
    }
    return { kind: "answer", value: input.value }
  }

  // --- rendering -----------------------------------------------------------------------------

  private renderLine(value: unknown): string | null {
    if (!isObject(value)) {
      return null
    }
    const plain = stringField(value, "text")
    if (plain !== null) {
      return plain
    }
    const key = stringField(value, "key")
    const ns = stringField(value, "ns")
    if (key === null || (ns !== "cmd" && ns !== "security")) {
      return null
    }
    return this.text(ns, key, stringRecord(value.params))
  }

  private renderLines(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return []
    }
    const out: string[] = []
    for (const entry of value) {
      const line = this.renderLine(entry)
      if (line !== null) {
        out.push(line)
      }
    }
    return out
  }

  private renderAsk(value: unknown): DialogueAsk | null {
    if (!isObject(value)) {
      return null
    }
    const label = this.renderLine(value.label)
    const echo = value.echo === "code" ? "code" : "plain"
    if (label === null) {
      return null
    }
    const choices: { key: string; label: string }[] = []
    if (Array.isArray(value.choices)) {
      for (const entry of value.choices) {
        if (!isObject(entry)) {
          continue
        }
        const key = stringField(entry, "key")
        const choiceLabel = this.renderLine(entry.label)
        if (key !== null && choiceLabel !== null) {
          choices.push({ key, label: choiceLabel })
        }
      }
    }
    return { kind: "text", label, echo, choices, canGoBack: value.canGoBack === true }
  }

  private renderTurn(value: unknown): DialogueTurn {
    if (!isObject(value)) {
      return dialogueFailed([])
    }
    const lines = this.renderLines(value.lines)
    if (value.outcome === "continue") {
      const ask = this.renderAsk(value.ask)
      if (ask === null) {
        return dialogueFailed(lines)
      }
      this.lastAsk = ask
      return dialogueContinue(lines, ask)
    }
    this.lastAsk = null
    return value.outcome === "done" ? dialogueDone(lines) : dialogueFailed(lines)
  }

  // --- the step loop -------------------------------------------------------------------------

  private applyEffects(effects: unknown): void {
    if (!Array.isArray(effects)) {
      return
    }
    for (const effect of effects) {
      if (!isObject(effect)) {
        continue
      }
      switch (effect.kind) {
        case "set_active":
          this.svc.setActive(effect.active === true)
          break
        case "clear_pending":
          this.svc.clearPending()
          break
        case "watch_connected": {
          const peer = stringField(effect, "peerDeviceId")
          const generation = effect.generation
          if (peer !== null && typeof generation === "number") {
            this.watchConnected(peer, generation)
          }
          break
        }
        default:
          break
      }
    }
  }

  private watchConnected(peer: string, generation: number): void {
    void this.svc.waitConnected(peer).then((connected) => {
      if (!connected || this.disposed) {
        return
      }
      void this.enqueue(async () => {
        if (this.disposed || this.sub !== null) {
          return
        }
        const turn = await this.run(JSON.stringify({ kind: "connected", generation }))
        const notify = this.notify
        if (turn !== null && notify !== null) {
          notify(turn)
        }
      })
    })
  }

  /** EN: Step Rust until it returns a turn, running each call it asks for. Null = nothing to show. */
  private async run(firstEvent: string): Promise<DialogueTurn | null> {
    let event = firstEvent
    for (;;) {
      if (this.disposed) {
        return null
      }
      const reply = parseReply(await this.svc.step(this.state, event))
      if (reply === null) {
        this.state = ""
        this.svc.clearPending()
        this.svc.setActive(false)
        return dialogueFailed([])
      }
      this.state = reply.state
      this.applyEffects(reply.effects)
      if (reply.turn !== null && reply.turn !== undefined) {
        return this.renderTurn(reply.turn)
      }
      if (!isObject(reply.call)) {
        return null
      }
      const outcome = await this.runCall(reply.call)
      if ("turn" in outcome) {
        return outcome.turn
      }
      event = JSON.stringify({ kind: "result", result: outcome.result })
    }
  }

  private async runCall(
    call: Record<string, unknown>
  ): Promise<{ result: Record<string, unknown> } | { turn: DialogueTurn }> {
    switch (call.call) {
      case "has_family":
        return { result: { hasFamily: await this.svc.hasFamily() } }
      case "create_invite":
        return { result: await this.svc.createInvite() }
      case "stage_invite":
        return { result: await this.svc.stageInvite(stringField(call, "code") ?? "") }
      case "create_offer":
        return { result: await this.svc.createOffer() }
      case "create_answer": {
        const answered = await this.svc.createAnswer(stringField(call, "offer") ?? "")
        const result: Record<string, unknown> = { ok: answered.ok, lines: answered.lines }
        if (answered.peerDeviceId !== null) {
          result.peerDeviceId = answered.peerDeviceId
        }
        return { result }
      }
      case "accept_answer":
        return { result: await this.svc.acceptAnswer(stringField(call, "answer") ?? "") }
      case "connect":
        return { result: this.connectResult(await this.svc.connect(stringField(call, "deviceId") ?? "")) }
      case "copy_outbound":
        return { result: await this.svc.copyOutbound() }
      case "save_outbound":
        return { result: this.saveResult(call.kind) }
      case "pick_file":
        return { result: { file: await this.svc.pickTextFile() } }
      case "password":
        return this.startPassword(stringField(call, "op") ?? "", this.renderLines(call.lines))
      default:
        this.state = ""
        this.svc.clearPending()
        this.svc.setActive(false)
        return { turn: dialogueFailed([]) }
    }
  }

  private connectResult(connected: SyncConnectStepResult): Record<string, unknown> {
    const result: Record<string, unknown> = {
      ok: connected.ok,
      lines: connected.lines,
      alreadyConnected: connected.alreadyConnected
    }
    const session = connected.session
    if (session !== null) {
      const out: Record<string, unknown> = { role: session.role, peerDisplayName: session.peerDisplayName }
      if (session.peerDeviceId !== null) {
        out.peerDeviceId = session.peerDeviceId
      }
      result.session = out
    }
    return result
  }

  private saveResult(kind: unknown): Record<string, unknown> {
    if (kind !== "invite" && kind !== "offer" && kind !== "answer") {
      return { ok: false }
    }
    const saved = this.svc.saveOutboundFile(kind)
    if (saved.savedName === null) {
      return { ok: false }
    }
    return { ok: true, savedName: saved.savedName }
  }

  private async startPassword(
    op: string,
    lead: string[]
  ): Promise<{ result: Record<string, unknown> } | { turn: DialogueTurn }> {
    const sub = this.svc.passwordFlow(op)
    if (sub === null) {
      return { result: { unavailable: true } }
    }
    const turn = await sub.start()
    if (turn.ask === null) {
      sub.dispose()
      return { result: { ok: turn.ok, lines: turn.lines, immediate: true } }
    }
    this.sub = sub
    this.lastAsk = null
    return { turn: dialogueContinue([...lead, ...turn.lines], turn.ask) }
  }

  private async replySub(sub: DialogueFlow, input: DialogueInput): Promise<DialogueTurn | null> {
    const turn = await sub.reply(input)
    if (turn.ask !== null) {
      return dialogueContinue(turn.lines, turn.ask)
    }
    sub.dispose()
    this.sub = null
    return this.run(JSON.stringify({ kind: "result", result: { ok: turn.ok, lines: turn.lines } }))
  }
}

export function createSyncDialogue(
  mode: SyncDialogueMode,
  services: SyncDialogueServices,
  text: SyncDialogueText
): DialogueFlow {
  return new SyncDialogue(mode, services, text)
}
