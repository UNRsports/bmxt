/**
 * EN: `sync -setup` / `sync -connect <id>` as prompt dialogues (todo §37), replacing the wizard
 *     panel. A state machine over injected services: Family choice → (password step) → invite
 *     out / in → role → offer / answer exchange. Codes are pasted on the prompt line (echoed only
 *     as a summary) or exchanged by clipboard / ticket file. No chrome / DOM / i18n imports, so
 *     Node unit tests drive it with fakes and a later GUI can reuse it unchanged.
 * JA: `sync -setup` / `sync -connect <id>` のプロンプト対話（todo §37。ウィザードの置き換え）。
 *     外から受け取る操作の上の状態機械で、Family の選択 →（パスワード）→ 招待の受け渡し → 役割 →
 *     offer / answer の交換と進む。コードはプロンプト行に貼る（ログには要約だけ）か、クリップボード ·
 *     チケットファイルで受け渡す。chrome · DOM · i18n を import しないので、Node の単体テストで偽物を
 *     差し込め、後の GUI もそのまま使える。
 */

import type { PickedTextFile } from "../../prompt-dialogue/pick-text-file.ts"
import type { CmdMessageKey } from "../../setting/i18n/ns/cmd"
import type { SecurityMessageKey } from "../../setting/i18n/ns/security"
import { matchDialogueChoice, sanitizeDialogueName } from "../../prompt-dialogue/dialogue-answer.ts"
import {
  dialogueContinue,
  dialogueDone,
  dialogueFailed,
  type DialogueAsk,
  type DialogueChoice,
  type DialogueFlow,
  type DialogueInput,
  type DialogueTurn
} from "../../prompt-dialogue/dialogue-types.ts"
import type { VaultStatus } from "../../security/vault/vault-types.ts"

export type SyncDialogueMode = { kind: "setup" } | { kind: "connect"; deviceId: string }

export type SyncStepResult = { ok: boolean; lines: string[] }

export type SyncConnectStepResult = SyncStepResult & {
  alreadyConnected: boolean
  session: { role: "offer" | "answer"; peerDeviceId: string | null; peerDisplayName: string } | null
}

export type SyncCodeRead =
  | { kind: "value"; code: string }
  | { kind: "invalid" }
  | { kind: "legacy" }
  | { kind: "cancel" }

export type SyncRtcFileRead =
  | { kind: "value"; code: string }
  | { kind: "invalid" }
  | { kind: "wrongRole"; actual: string }

export type SyncOutboundFileKind = "invite" | "offer" | "answer"

export type SyncPasswordOp = "set" | "unlock" | "join"

export type SyncDialogueServices = {
  loadVaultStatus: () => Promise<VaultStatus>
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
  saveOutboundFile: (kind: SyncOutboundFileKind) => SyncStepResult
  pickTextFile: () => Promise<PickedTextFile>
  readInvitePaste: (raw: string) => SyncCodeRead
  readInviteFile: (text: string) => SyncCodeRead
  readRtcPaste: (raw: string) => SyncCodeRead
  readRtcFile: (text: string, expected: "offer" | "answer") => SyncRtcFileRead
  /** EN: Null when the password dialogue cannot be built. */
  passwordFlow: (op: SyncPasswordOp) => DialogueFlow | null
  setActive: (active: boolean) => void
}

export type SyncDialogueText = {
  cmd: (key: CmdMessageKey, params?: Record<string, string>) => string
  security: (key: SecurityMessageKey, params?: Record<string, string>) => string
}

/** EN: What follows a password sub-dialogue once it succeeds. */
type AfterPassword = "create" | "continue" | "role" | "connect"

type Step =
  | { id: "idle" }
  | { id: "family" }
  | { id: "password"; sub: DialogueFlow; then: AfterPassword }
  | { id: "inviteIn" }
  | { id: "inviteOut" }
  | { id: "role" }
  | { id: "offerOut" }
  | { id: "offerIn" }
  | { id: "answerOut" }

const KEY_COPY = "c"
const KEY_SAVE = "s"
const KEY_OPEN = "o"
const KEY_NEXT = "n"

class SyncDialogue implements DialogueFlow {
  private step: Step = { id: "idle" }
  private hasFamilyNow = false
  private peerName: string | null = null
  private peerDeviceId: string | null = null
  /** EN: Bumped on every step change so a late "connected" only ends the step it was started for. */
  private generation = 0
  private notify: ((turn: DialogueTurn) => void) | null = null

  private readonly mode: SyncDialogueMode
  private readonly svc: SyncDialogueServices
  private readonly t: SyncDialogueText

  constructor(mode: SyncDialogueMode, svc: SyncDialogueServices, t: SyncDialogueText) {
    this.mode = mode
    this.svc = svc
    this.t = t
  }

  setNotifier(notify: ((turn: DialogueTurn) => void) | null): void {
    this.notify = notify
  }

  async start(): Promise<DialogueTurn> {
    this.svc.setActive(true)
    this.svc.clearPending()
    const status = await this.svc.loadVaultStatus()
    const blocked = this.blockedByStatus(status)
    if (blocked !== null) {
      return this.finishFailed(blocked)
    }
    if (this.mode.kind === "connect") {
      if (status.kind === "none") {
        return this.finishFailed([this.t.security("security.vault.guidance.none")])
      }
      return this.needUnlocked(status, "connect", [])
    }
    this.hasFamilyNow = await this.svc.hasFamily()
    return this.toFamily([])
  }

  async reply(input: DialogueInput): Promise<DialogueTurn> {
    const step = this.step
    if (step.id === "password") {
      return this.replyPassword(step.sub, step.then, input)
    }
    if (input.kind === "cancel") {
      return this.cancel()
    }
    if (input.kind === "back") {
      return this.goBack()
    }
    const value = input.value
    switch (step.id) {
      case "family":
        return this.onFamily(value)
      case "inviteIn":
        return this.onInviteIn(value)
      case "inviteOut":
        return this.onInviteOut(value)
      case "role":
        return this.onRole(value)
      case "offerOut":
        return this.onOfferOut(value)
      case "offerIn":
        return this.onOfferIn(value)
      case "answerOut":
        return this.onAnswerOut(value)
      case "idle":
        return this.finishFailed([])
    }
  }

  dispose(): void {
    const step = this.step
    if (step.id === "password") {
      step.sub.dispose()
    }
    this.setStep({ id: "idle" })
    this.notify = null
    this.svc.clearPending()
    this.svc.setActive(false)
  }

  // --- step plumbing -------------------------------------------------------------------------

  private setStep(step: Step): void {
    this.step = step
    this.generation += 1
  }

  private finishDone(lines: string[]): DialogueTurn {
    this.setStep({ id: "idle" })
    this.svc.clearPending()
    this.svc.setActive(false)
    return dialogueDone(lines)
  }

  private finishFailed(lines: string[]): DialogueTurn {
    this.setStep({ id: "idle" })
    this.svc.clearPending()
    this.svc.setActive(false)
    return dialogueFailed(lines)
  }

  private cancel(): DialogueTurn {
    return this.finishFailed([this.t.cmd("cmd.sync.setup.cancelled")])
  }

  private isSetup(): boolean {
    return this.mode.kind === "setup"
  }

  private blockedByStatus(status: VaultStatus): string[] | null {
    if (status.kind === "legacy") {
      return [this.t.security("security.vault.guidance.legacy")]
    }
    if (status.kind === "newer") {
      return [this.t.security("security.vault.guidance.newer")]
    }
    return null
  }

  private choice(key: string, label: string): DialogueChoice {
    return { key, label }
  }

  private textAsk(
    labelKey: CmdMessageKey,
    echo: "plain" | "code",
    choices: DialogueChoice[],
    canGoBack: boolean
  ): DialogueAsk {
    return { kind: "text", label: this.t.cmd(labelKey), echo, choices, canGoBack }
  }

  // --- asks ----------------------------------------------------------------------------------

  private familyAsk(): DialogueAsk {
    const choices = [
      this.choice("1", this.t.cmd("cmd.sync.wizard.choiceCreateFamily")),
      this.choice("2", this.t.cmd("cmd.sync.wizard.choiceJoinFamily"))
    ]
    if (this.hasFamilyNow) {
      choices.push(this.choice("3", this.t.cmd("cmd.sync.wizard.choiceContinueFamily")))
    }
    return this.textAsk("cmd.sync.dialogue.askChoice", "plain", choices, false)
  }

  private inviteInAsk(): DialogueAsk {
    return this.textAsk(
      "cmd.sync.dialogue.askInvite",
      "code",
      [this.choice(KEY_OPEN, this.t.cmd("cmd.sync.dialogue.choiceOpenInvite"))],
      true
    )
  }

  private inviteOutAsk(): DialogueAsk {
    return this.textAsk(
      "cmd.sync.dialogue.askChoice",
      "plain",
      [
        this.choice(KEY_COPY, this.t.cmd("cmd.sync.dialogue.choiceCopy")),
        this.choice(KEY_SAVE, this.t.cmd("cmd.sync.dialogue.choiceSave")),
        this.choice(KEY_NEXT, this.t.cmd("cmd.sync.wizard.continueToRole"))
      ],
      true
    )
  }

  private roleAsk(): DialogueAsk {
    return this.textAsk(
      "cmd.sync.dialogue.askChoice",
      "plain",
      [
        this.choice("1", this.t.cmd("cmd.sync.wizard.choiceOffer")),
        this.choice("2", this.t.cmd("cmd.sync.wizard.choiceAnswer"))
      ],
      true
    )
  }

  private offerOutAsk(): DialogueAsk {
    return this.textAsk(
      "cmd.sync.dialogue.askAnswer",
      "code",
      [
        this.choice(KEY_COPY, this.t.cmd("cmd.sync.dialogue.choiceCopy")),
        this.choice(KEY_SAVE, this.t.cmd("cmd.sync.dialogue.choiceSave")),
        this.choice(KEY_OPEN, this.t.cmd("cmd.sync.dialogue.choiceOpenAnswer"))
      ],
      this.isSetup()
    )
  }

  private offerInAsk(): DialogueAsk {
    return this.textAsk(
      "cmd.sync.dialogue.askOffer",
      "code",
      [this.choice(KEY_OPEN, this.t.cmd("cmd.sync.dialogue.choiceOpenOffer"))],
      this.isSetup()
    )
  }

  private answerOutAsk(): DialogueAsk {
    return this.textAsk(
      "cmd.sync.dialogue.askChoice",
      "plain",
      [
        this.choice(KEY_COPY, this.t.cmd("cmd.sync.dialogue.choiceCopy")),
        this.choice(KEY_SAVE, this.t.cmd("cmd.sync.dialogue.choiceSave")),
        this.choice(KEY_NEXT, this.t.cmd("cmd.sync.dialogue.choiceClose"))
      ],
      true
    )
  }

  private keyOf(value: string, ask: DialogueAsk): string | null {
    if (ask.kind !== "text") {
      return null
    }
    return matchDialogueChoice(value, ask.choices)
  }

  private invalidChoice(ask: DialogueAsk): DialogueTurn {
    return dialogueContinue([this.t.cmd("cmd.sync.setup.invalidChoice")], ask)
  }

  // --- transitions ---------------------------------------------------------------------------

  private toFamily(lines: string[]): DialogueTurn {
    this.setStep({ id: "family" })
    return dialogueContinue([...lines, this.t.cmd("cmd.sync.setup.family.intro")], this.familyAsk())
  }

  private toRole(lines: string[]): DialogueTurn {
    this.setStep({ id: "role" })
    return dialogueContinue([...lines, this.t.cmd("cmd.sync.setup.role.intro")], this.roleAsk())
  }

  private toInviteIn(lines: string[]): DialogueTurn {
    this.setStep({ id: "inviteIn" })
    return dialogueContinue([...lines, this.t.cmd("cmd.sync.dialogue.pasteInvite")], this.inviteInAsk())
  }

  private toOfferIn(lines: string[]): DialogueTurn {
    this.setStep({ id: "offerIn" })
    const lead =
      this.peerName !== null
        ? this.t.cmd("cmd.sync.dialogue.pasteOfferNamed", { name: this.peerName })
        : this.t.cmd("cmd.sync.dialogue.pasteOffer")
    return dialogueContinue([...lines, lead], this.offerInAsk())
  }

  private toOfferOut(lines: string[]): DialogueTurn {
    this.setStep({ id: "offerOut" })
    const lead =
      this.peerName !== null
        ? this.t.cmd("cmd.sync.dialogue.offerReadyNamed", { name: this.peerName })
        : this.t.cmd("cmd.sync.dialogue.offerReady")
    return dialogueContinue([...lines, lead], this.offerOutAsk())
  }

  private toAnswerOut(lines: string[]): DialogueTurn {
    this.setStep({ id: "answerOut" })
    const generation = this.generation
    const peer = this.peerDeviceId
    if (peer !== null) {
      void this.svc.waitConnected(peer).then((connected) => {
        if (!connected || this.generation !== generation || this.step.id !== "answerOut") {
          return
        }
        const turn = this.finishDone([this.t.cmd("cmd.sync.setup.done")])
        const notify = this.notify
        if (notify !== null) {
          notify(turn)
        }
      })
    }
    return dialogueContinue([...lines, this.t.cmd("cmd.sync.dialogue.answerReady")], this.answerOutAsk())
  }

  private goBack(): DialogueTurn {
    const step = this.step
    switch (step.id) {
      case "inviteIn":
      case "role":
        return this.toFamily([])
      case "inviteOut":
        this.svc.clearPending()
        return this.toFamily([])
      case "offerOut":
      case "offerIn":
        if (!this.isSetup()) {
          return dialogueContinue([], step.id === "offerOut" ? this.offerOutAsk() : this.offerInAsk())
        }
        this.svc.clearPending()
        return this.toRole([])
      case "answerOut":
        this.svc.clearPending()
        return this.toOfferIn([])
      case "family":
        return dialogueContinue([], this.familyAsk())
      case "password":
      case "idle":
        return this.finishFailed([])
    }
  }

  // --- password sub-dialogue -----------------------------------------------------------------

  /** EN: Run `then` now when unlocked; otherwise ask for the password first (set or unlock). */
  private async needUnlocked(status: VaultStatus, then: AfterPassword, lines: string[]): Promise<DialogueTurn> {
    if (status.kind === "unlocked") {
      return this.after(then, lines)
    }
    if (status.kind === "none") {
      return this.startPassword("set", then, [...lines, this.t.cmd("cmd.sync.dialogue.passwordFirstSet")])
    }
    if (status.kind === "locked") {
      return this.startPassword("unlock", then, [...lines, this.t.cmd("cmd.sync.dialogue.passwordFirstUnlock")])
    }
    const blocked = this.blockedByStatus(status)
    return this.finishFailed([...lines, ...(blocked ?? [])])
  }

  private async startPassword(op: "set" | "unlock" | "join", then: AfterPassword, lines: string[]): Promise<DialogueTurn> {
    const sub = this.svc.passwordFlow(op)
    if (sub === null) {
      return this.finishFailed(lines)
    }
    const turn = await sub.start()
    if (turn.ask === null) {
      sub.dispose()
      if (!turn.ok) {
        return this.finishFailed([...lines, ...turn.lines])
      }
      return this.after(then, [...lines, ...turn.lines])
    }
    this.setStep({ id: "password", sub, then })
    return dialogueContinue([...lines, ...turn.lines], turn.ask)
  }

  private async replyPassword(sub: DialogueFlow, then: AfterPassword, input: DialogueInput): Promise<DialogueTurn> {
    const turn = await sub.reply(input)
    if (turn.ask !== null) {
      return dialogueContinue(turn.lines, turn.ask)
    }
    sub.dispose()
    if (!turn.ok) {
      return this.finishFailed([...turn.lines, this.t.cmd("cmd.sync.setup.cancelled")])
    }
    return this.after(then, turn.lines)
  }

  private async after(then: AfterPassword, lines: string[]): Promise<DialogueTurn> {
    switch (then) {
      case "create":
        return this.createInvite(lines)
      case "continue":
        return this.toRole(lines)
      case "role":
        this.hasFamilyNow = true
        return this.toRole([...lines, this.t.cmd("cmd.sync.setup.familyReadyJoined")])
      case "connect":
        return this.connect(lines)
    }
  }

  // --- setup steps ---------------------------------------------------------------------------

  private async onFamily(value: string): Promise<DialogueTurn> {
    const ask = this.familyAsk()
    const key = this.keyOf(value, ask)
    if (key === "1" || key === "3") {
      const status = await this.svc.loadVaultStatus()
      return this.needUnlocked(status, key === "1" ? "create" : "continue", [])
    }
    if (key === "2") {
      return this.toInviteIn([])
    }
    return this.invalidChoice(ask)
  }

  private async createInvite(lines: string[]): Promise<DialogueTurn> {
    const result = await this.svc.createInvite()
    if (!result.ok) {
      this.setStep({ id: "family" })
      return dialogueContinue(
        [...lines, ...result.lines, this.t.cmd("cmd.sync.setup.retryFamily")],
        this.familyAsk()
      )
    }
    this.hasFamilyNow = true
    this.setStep({ id: "inviteOut" })
    return dialogueContinue([...lines, this.t.cmd("cmd.sync.dialogue.inviteReady")], this.inviteOutAsk())
  }

  private async onInviteIn(value: string): Promise<DialogueTurn> {
    const ask = this.inviteInAsk()
    let read: SyncCodeRead
    if (this.keyOf(value, ask) === KEY_OPEN) {
      const file = await this.svc.pickTextFile()
      if (file.kind !== "text") {
        return dialogueContinue([this.fileProblemLine(file)], ask)
      }
      read = this.svc.readInviteFile(file.text)
      if (read.kind === "invalid") {
        return dialogueContinue([this.t.cmd("cmd.sync.wizard.invalidInviteFile")], ask)
      }
    } else {
      read = this.svc.readInvitePaste(value)
    }
    if (read.kind === "cancel") {
      return this.cancel()
    }
    if (read.kind === "legacy") {
      return dialogueContinue([this.t.security("security.vault.inviteLegacy")], ask)
    }
    if (read.kind === "invalid") {
      return dialogueContinue([this.t.cmd("cmd.sync.wizard.invalidInvite")], ask)
    }
    const staged = await this.svc.stageInvite(read.code)
    if (!staged.ok) {
      return dialogueContinue(staged.lines, ask)
    }
    if (!staged.pendingPassword) {
      return this.after("role", [])
    }
    return this.startPassword("join", "role", [])
  }

  private async onInviteOut(value: string): Promise<DialogueTurn> {
    const ask = this.inviteOutAsk()
    const key = this.keyOf(value, ask)
    if (key === KEY_COPY) {
      const copied = await this.svc.copyOutbound()
      return dialogueContinue(copied.lines, ask)
    }
    if (key === KEY_SAVE) {
      return dialogueContinue(this.svc.saveOutboundFile("invite").lines, ask)
    }
    if (key === KEY_NEXT) {
      this.svc.clearPending()
      return this.toRole([])
    }
    return this.invalidChoice(ask)
  }

  private async onRole(value: string): Promise<DialogueTurn> {
    const ask = this.roleAsk()
    const key = this.keyOf(value, ask)
    if (key === "1") {
      const offered = await this.svc.createOffer()
      if (!offered.ok) {
        return dialogueContinue(offered.lines, ask)
      }
      return this.toOfferOut([])
    }
    if (key === "2") {
      return this.toOfferIn([])
    }
    return this.invalidChoice(ask)
  }

  // --- handshake steps (setup and connect) ---------------------------------------------------

  private fileProblemLine(file: Exclude<PickedTextFile, { kind: "text" }>): string {
    if (file.kind === "cancelled") {
      return this.t.cmd("cmd.sync.dialogue.fileCancelled")
    }
    if (file.kind === "unavailable") {
      return this.t.cmd("cmd.sync.dialogue.fileUnavailable")
    }
    return this.t.cmd("cmd.sync.wizard.openFileFailed")
  }

  /** EN: A handshake code from the prompt line or a ticket file; a turn when it is unusable. */
  private async readRtc(
    value: string,
    ask: DialogueAsk,
    expected: "offer" | "answer"
  ): Promise<{ code: string } | { turn: DialogueTurn }> {
    if (this.keyOf(value, ask) === KEY_OPEN) {
      const file = await this.svc.pickTextFile()
      if (file.kind !== "text") {
        return { turn: dialogueContinue([this.fileProblemLine(file)], ask) }
      }
      const read = this.svc.readRtcFile(file.text, expected)
      if (read.kind === "wrongRole") {
        return {
          turn: dialogueContinue(
            [this.t.cmd("cmd.sync.wizard.wrongHandshakeFileRole", { expected, actual: read.actual })],
            ask
          )
        }
      }
      if (read.kind === "invalid") {
        return { turn: dialogueContinue([this.t.cmd("cmd.sync.wizard.invalidHandshakeFile")], ask) }
      }
      return { code: read.code }
    }
    const read = this.svc.readRtcPaste(value)
    if (read.kind === "cancel") {
      return { turn: this.cancel() }
    }
    if (read.kind !== "value") {
      return { turn: dialogueContinue([this.t.cmd("cmd.sync.wizard.invalidRtcCode")], ask) }
    }
    return { code: read.code }
  }

  private async onOfferOut(value: string): Promise<DialogueTurn> {
    const ask = this.offerOutAsk()
    const key = this.keyOf(value, ask)
    if (key === KEY_COPY) {
      const copied = await this.svc.copyOutbound()
      return dialogueContinue(copied.lines, ask)
    }
    if (key === KEY_SAVE) {
      return dialogueContinue(this.svc.saveOutboundFile("offer").lines, ask)
    }
    const read = await this.readRtc(value, ask, "answer")
    if ("turn" in read) {
      return read.turn
    }
    const accepted = await this.svc.acceptAnswer(read.code)
    if (accepted.ok) {
      return this.finishDone([...accepted.lines, this.t.cmd("cmd.sync.setup.done")])
    }
    if (accepted.spent) {
      return this.finishFailed([...accepted.lines, this.t.cmd("cmd.sync.setup.acceptRetryHint")])
    }
    return dialogueContinue(accepted.lines, ask)
  }

  private async onOfferIn(value: string): Promise<DialogueTurn> {
    const ask = this.offerInAsk()
    const read = await this.readRtc(value, ask, "offer")
    if ("turn" in read) {
      return read.turn
    }
    const answered = await this.svc.createAnswer(read.code)
    if (!answered.ok) {
      return dialogueContinue(answered.lines, ask)
    }
    if (answered.peerDeviceId !== null) {
      this.peerDeviceId = answered.peerDeviceId
    }
    return this.toAnswerOut([])
  }

  private async onAnswerOut(value: string): Promise<DialogueTurn> {
    const ask = this.answerOutAsk()
    const key = this.keyOf(value, ask)
    if (key === KEY_COPY) {
      const copied = await this.svc.copyOutbound()
      return dialogueContinue(copied.lines, ask)
    }
    if (key === KEY_SAVE) {
      return dialogueContinue(this.svc.saveOutboundFile("answer").lines, ask)
    }
    if (key === KEY_NEXT) {
      return this.finishDone([this.t.cmd("cmd.sync.dialogue.closedAnswer")])
    }
    return this.invalidChoice(ask)
  }

  private async connect(lines: string[]): Promise<DialogueTurn> {
    if (this.mode.kind !== "connect") {
      return this.finishFailed(lines)
    }
    const result = await this.svc.connect(this.mode.deviceId)
    const all = [...lines, ...result.lines]
    if (!result.ok) {
      return this.finishFailed(all)
    }
    const session = result.session
    if (result.alreadyConnected || session === null) {
      return this.finishDone(all)
    }
    this.peerName = sanitizeDialogueName(session.peerDisplayName)
    this.peerDeviceId = session.peerDeviceId
    if (session.role === "offer") {
      return this.toOfferOut(all)
    }
    return this.toOfferIn(all)
  }
}

export function createSyncDialogue(
  mode: SyncDialogueMode,
  services: SyncDialogueServices,
  text: SyncDialogueText
): DialogueFlow {
  return new SyncDialogue(mode, services, text)
}
