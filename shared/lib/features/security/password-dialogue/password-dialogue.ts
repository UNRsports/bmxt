/**
 * EN: `password` command dialogues (todo §37) as a state machine over injected vault services.
 *     Secrets are asked with `kind: "secret"` (the separate password field) and held only between
 *     the steps that need them; `dispose` drops them. No chrome / WASM / i18n imports, so Node unit
 *     tests drive it with fakes and a later GUI can reuse it unchanged.
 * JA: `password` コマンドの対話（todo §37）。金庫の操作を外から受け取る状態機械。パスワードは
 *     `kind: "secret"`（専用のパスワード欄）で尋ね、必要な手順の間だけ保持し、`dispose` で手放す。
 *     chrome · WASM · i18n を import しないので、Node の単体テストで偽物を差し込め、後の GUI もそのまま使える。
 */

import type { SecurityMessageKey } from "../../setting/i18n/ns/security"
import { sanitizeDialogueName } from "../../prompt-dialogue/dialogue-answer.ts"
import {
  dialogueContinue,
  dialogueDone,
  dialogueFailed,
  type DialogueAsk,
  type DialogueFlow,
  type DialogueInput,
  type DialogueTurn
} from "../../prompt-dialogue/dialogue-types.ts"
import type { SECURITY_RESET_TARGETS, LEGACY_PURGE_KEPT, LEGACY_PURGE_TARGETS } from "../legacy-purge/legacy-purge.ts"
import type { CompleteJoinResult, PendingJoin } from "../vault/pending-join.ts"
import type { ApprovalSessionMinutes, VaultActionError, VaultActionResult } from "../vault/vault-actions.ts"
import { isRetryablePasswordError, vaultErrorMessage } from "../vault/vault-error-keys.ts"
import type { VaultStatus } from "../vault/vault-types.ts"

export const PASSWORD_OPS = [
  "status",
  "set",
  "unlock",
  "lock",
  "change",
  "session",
  "join",
  "purge_legacy",
  "reset"
] as const
export type PasswordOpName = (typeof PASSWORD_OPS)[number]

export const PURGE_CONFIRM_WORD = "discard"
export const RESET_CONFIRM_WORD = "reset"
export const PASSWORD_MAX_ATTEMPTS = 3

export type PasswordServices = {
  loadStatus: () => Promise<VaultStatus>
  loadPendingJoin: () => Promise<PendingJoin | null>
  createVault: (password: string) => Promise<VaultActionResult>
  unlockVault: (password: string) => Promise<VaultActionResult>
  lockVault: () => Promise<void>
  changeVaultPassword: (current: string, next: string) => Promise<VaultActionResult>
  openApprovalSession: (password: string, minutes: ApprovalSessionMinutes) => Promise<VaultActionResult>
  completePendingJoin: (password: string) => Promise<CompleteJoinResult>
  purgeLegacyData: () => Promise<boolean>
  resetSecurityData: () => Promise<void>
  nowMs: () => number
  legacyTargets: readonly (typeof LEGACY_PURGE_TARGETS)[number][]
  legacyKept: readonly (typeof LEGACY_PURGE_KEPT)[number][]
  resetTargets: readonly (typeof SECURITY_RESET_TARGETS)[number][]
}

export type PasswordText = (key: SecurityMessageKey, params?: Record<string, string>) => string

type Step =
  | { id: "idle" }
  | { id: "password" }
  | { id: "current" }
  | { id: "new"; current: string | null }
  | { id: "repeat"; current: string | null; first: string }
  | { id: "confirm"; word: string }

export function isPasswordOpName(value: string): value is PasswordOpName {
  for (const op of PASSWORD_OPS) {
    if (op === value) {
      return true
    }
  }
  return false
}

function remainingParts(expiresAtMs: number, nowMs: number): { minutes: string; seconds: string } {
  const total = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000))
  return { minutes: String(Math.floor(total / 60)), seconds: String(total % 60).padStart(2, "0") }
}

class PasswordDialogue implements DialogueFlow {
  private step: Step = { id: "idle" }
  private failures = 0
  /** EN: True once `password -reset` wiped the data (the new-password steps follow). */
  private afterReset = false

  private readonly op: PasswordOpName
  private readonly minutes: ApprovalSessionMinutes | null
  private readonly svc: PasswordServices
  private readonly t: PasswordText

  constructor(
    op: PasswordOpName,
    minutes: ApprovalSessionMinutes | null,
    svc: PasswordServices,
    t: PasswordText
  ) {
    this.op = op
    this.minutes = minutes
    this.svc = svc
    this.t = t
  }

  async start(): Promise<DialogueTurn> {
    switch (this.op) {
      case "status":
        return dialogueDone(await this.statusLines())
      case "lock":
        return this.lock()
      case "set":
        return this.startSet()
      case "unlock":
        return this.startUnlock()
      case "change":
        return this.startChange()
      case "session":
        return this.startSession()
      case "join":
        return this.startJoin()
      case "purge_legacy":
        return this.startPurge()
      case "reset":
        return this.startReset()
    }
  }

  async reply(input: DialogueInput): Promise<DialogueTurn> {
    if (input.kind !== "answer") {
      return this.finishFailed([this.t(this.cancelKey())])
    }
    const value = input.value
    const step = this.step
    switch (step.id) {
      case "password":
        return this.onPassword(value)
      case "current":
        this.step = { id: "new", current: value }
        return dialogueContinue([], this.secret("security.password.ask.newPassword"))
      case "new":
        this.step = { id: "repeat", current: step.current, first: value }
        return dialogueContinue([], this.secret("security.password.ask.repeat"))
      case "repeat":
        return this.onRepeat(step.current, step.first, value)
      case "confirm":
        return this.onConfirm(step.word, value)
      case "idle":
        return this.finishFailed([])
    }
  }

  dispose(): void {
    this.step = { id: "idle" }
  }

  private cancelKey(): SecurityMessageKey {
    if (this.op === "purge_legacy" && !this.afterReset) {
      return "security.password.purge.declined"
    }
    if (this.op === "reset" && !this.afterReset) {
      return "security.password.reset.declined"
    }
    return "security.password.cancelled"
  }

  private secret(key: SecurityMessageKey): DialogueAsk {
    return { kind: "secret", label: this.t(key) }
  }

  private confirmAsk(): DialogueAsk {
    return {
      kind: "text",
      label: this.t("security.password.ask.confirmWord"),
      echo: "plain",
      choices: [],
      canGoBack: false
    }
  }

  private finishFailed(lines: string[]): DialogueTurn {
    this.step = { id: "idle" }
    return dialogueFailed(lines)
  }

  private finishDone(lines: string[]): DialogueTurn {
    this.step = { id: "idle" }
    return dialogueDone(lines)
  }

  private errorLine(error: VaultActionError | "no_pending", keyGen?: number): string {
    const message = vaultErrorMessage(error, keyGen)
    return this.t(message.key, message.params)
  }

  /** EN: Count a failed entry; null = may retry, otherwise the stop turn. */
  private countFailure(lines: string[]): DialogueTurn | null {
    this.failures += 1
    if (this.failures >= PASSWORD_MAX_ATTEMPTS) {
      return this.finishFailed([...lines, this.t("security.password.tooManyAttempts")])
    }
    return null
  }

  /** EN: Lines that stop an op when the vault is not usable; null when it is (locked / unlocked). */
  private blockedByStatus(status: VaultStatus): string[] | null {
    if (status.kind === "legacy") {
      return [this.t("security.vault.error.legacy_pending"), this.t("security.password.hint.legacy")]
    }
    if (status.kind === "none") {
      return [this.t("security.vault.error.no_vault"), this.t("security.password.hint.none")]
    }
    if (status.kind === "newer") {
      return [this.t("security.vault.guidance.newer")]
    }
    return null
  }

  private stateText(status: VaultStatus): string {
    if (status.kind === "newer") {
      return this.t("security.password.state.newer", { keyGen: String(status.keyGen) })
    }
    return this.t(`security.password.state.${status.kind}`)
  }

  private async statusLines(): Promise<string[]> {
    const [status, pending] = await Promise.all([this.svc.loadStatus(), this.svc.loadPendingJoin()])
    const lines = [this.t("security.password.status.line", { state: this.stateText(status) })]
    if (status.kind === "locked" || status.kind === "unlocked") {
      lines.push(
        status.familyId === null
          ? this.t("security.password.status.noFamily")
          : this.t("security.password.status.family", { familyId: status.familyId })
      )
    }
    if (status.kind === "unlocked") {
      const end = status.approvalExpiresAtMs
      const now = this.svc.nowMs()
      lines.push(
        end !== null && end > now
          ? this.t("security.password.status.session", remainingParts(end, now))
          : this.t("security.password.status.noSession")
      )
    }
    if (pending !== null && status.kind !== "legacy" && status.kind !== "newer") {
      lines.push(this.t("security.password.status.pendingJoin"))
    }
    if (status.kind === "legacy") {
      lines.push(this.t("security.password.hint.legacy"))
    } else if (status.kind === "none") {
      lines.push(this.t("security.password.hint.none"))
    } else if (status.kind === "locked") {
      lines.push(this.t("security.password.hint.locked"))
    }
    return lines
  }

  private async lock(): Promise<DialogueTurn> {
    const status = await this.svc.loadStatus()
    if (status.kind === "unlocked") {
      await this.svc.lockVault()
      return this.finishDone([this.t("security.password.lock.done")])
    }
    if (status.kind === "locked") {
      return this.finishDone([this.t("security.password.lock.already")])
    }
    return this.finishDone(await this.statusLines())
  }

  private async startSet(): Promise<DialogueTurn> {
    const status = await this.svc.loadStatus()
    if (status.kind === "legacy") {
      return this.finishFailed([
        this.t("security.vault.error.legacy_pending"),
        this.t("security.password.hint.legacy")
      ])
    }
    if (status.kind === "newer") {
      return this.finishFailed([this.t("security.vault.guidance.newer")])
    }
    if (status.kind !== "none") {
      return this.finishFailed([
        this.t("security.vault.error.vault_exists"),
        this.t("security.password.hint.change")
      ])
    }
    this.step = { id: "new", current: null }
    return dialogueContinue(
      [this.t("security.password.set.lead"), this.t("security.vault.agentWarning")],
      this.secret("security.password.ask.newPassword")
    )
  }

  private async startUnlock(): Promise<DialogueTurn> {
    const status = await this.svc.loadStatus()
    const blocked = this.blockedByStatus(status)
    if (blocked !== null) {
      return this.finishFailed(blocked)
    }
    if (status.kind === "unlocked") {
      return this.finishDone([this.t("security.password.unlock.already")])
    }
    this.step = { id: "password" }
    return dialogueContinue(
      [this.t("security.vault.agentWarning")],
      this.secret("security.password.ask.password")
    )
  }

  private async startChange(): Promise<DialogueTurn> {
    const status = await this.svc.loadStatus()
    const blocked = this.blockedByStatus(status)
    if (blocked !== null) {
      return this.finishFailed(blocked)
    }
    this.step = { id: "current" }
    return dialogueContinue(
      [this.t("security.password.change.lead"), this.t("security.vault.agentWarning")],
      this.secret("security.password.ask.current")
    )
  }

  private async startSession(): Promise<DialogueTurn> {
    const status = await this.svc.loadStatus()
    const blocked = this.blockedByStatus(status)
    if (blocked !== null) {
      return this.finishFailed(blocked)
    }
    const minutes = String(this.minutes ?? 5)
    this.step = { id: "password" }
    return dialogueContinue(
      [this.t("security.password.session.lead", { minutes }), this.t("security.vault.agentWarning")],
      this.secret("security.password.ask.password")
    )
  }

  private async startJoin(): Promise<DialogueTurn> {
    const [status, pending] = await Promise.all([this.svc.loadStatus(), this.svc.loadPendingJoin()])
    if (status.kind === "legacy") {
      return this.finishFailed([
        this.t("security.vault.error.legacy_pending"),
        this.t("security.password.hint.legacy")
      ])
    }
    if (status.kind === "newer") {
      return this.finishFailed([this.t("security.vault.guidance.newer")])
    }
    if (pending === null) {
      return this.finishFailed([
        this.t("security.vault.error.no_pending"),
        this.t("security.password.hint.pair")
      ])
    }
    this.step = { id: "password" }
    return dialogueContinue(
      [this.t("security.password.join.lead"), this.t("security.vault.agentWarning")],
      this.secret("security.password.ask.invitePassword")
    )
  }

  private async startPurge(): Promise<DialogueTurn> {
    const status = await this.svc.loadStatus()
    if (status.kind !== "legacy") {
      return this.finishDone([this.t("security.password.purge.notNeeded")])
    }
    const lines = [
      this.t("security.legacy.title"),
      this.t("security.legacy.reason"),
      this.t("security.legacy.targetsTitle")
    ]
    for (const target of this.svc.legacyTargets) {
      lines.push(`  - ${this.t(`security.legacy.target.${target}`)}`)
    }
    lines.push(this.t("security.legacy.keptTitle"))
    for (const kept of this.svc.legacyKept) {
      lines.push(`  - ${this.t(`security.legacy.kept.${kept}`)}`)
    }
    lines.push(this.t("security.legacy.backup"), this.t("security.password.purge.confirmPrompt"))
    this.step = { id: "confirm", word: PURGE_CONFIRM_WORD }
    return dialogueContinue(lines, this.confirmAsk())
  }

  private async startReset(): Promise<DialogueTurn> {
    const lines = [
      this.t("security.password.reset.title"),
      this.t("security.password.reset.reason"),
      this.t("security.password.reset.agent"),
      this.t("security.password.reset.targetsTitle")
    ]
    for (const target of this.svc.resetTargets) {
      lines.push(`  - ${this.t(`security.password.reset.target.${target}`)}`)
    }
    lines.push(this.t("security.password.reset.kept"), this.t("security.password.reset.confirmPrompt"))
    this.step = { id: "confirm", word: RESET_CONFIRM_WORD }
    return dialogueContinue(lines, this.confirmAsk())
  }

  private async onConfirm(word: string, value: string): Promise<DialogueTurn> {
    if (value.trim() !== word) {
      return this.finishFailed([this.t(this.cancelKey())])
    }
    if (this.op === "purge_legacy") {
      const purged = await this.svc.purgeLegacyData()
      if (!purged) {
        return this.finishDone([this.t("security.password.purge.notNeeded")])
      }
      return this.finishDone([this.t("security.legacy.done"), this.t("security.password.purge.next")])
    }
    await this.svc.resetSecurityData()
    this.afterReset = true
    this.failures = 0
    this.step = { id: "new", current: null }
    return dialogueContinue(
      [this.t("security.password.reset.done"), this.t("security.password.set.lead")],
      this.secret("security.password.ask.newPassword")
    )
  }

  private async onPassword(value: string): Promise<DialogueTurn> {
    if (this.op === "join") {
      const joined = await this.svc.completePendingJoin(value)
      if (joined.ok === false) {
        return this.retryPassword(joined.error)
      }
      return this.finishDone([
        this.t("security.password.join.done", {
          familyId: joined.plain.familyId,
          name: sanitizeDialogueName(joined.plain.fromDisplayName)
        })
      ])
    }
    if (this.op === "session") {
      const minutes = this.minutes ?? 5
      const opened = await this.svc.openApprovalSession(value, minutes)
      if (opened.ok === false) {
        return this.retryPassword(opened.error, opened.keyGen)
      }
      return this.finishDone([this.t("security.password.session.done", { minutes: String(minutes) })])
    }
    const unlocked = await this.svc.unlockVault(value)
    if (unlocked.ok === false) {
      return this.retryPassword(unlocked.error, unlocked.keyGen)
    }
    return this.finishDone([this.t("security.password.unlock.done")])
  }

  private retryPassword(error: VaultActionError | "no_pending", keyGen?: number): DialogueTurn {
    const line = this.errorLine(error, keyGen)
    if (!isRetryablePasswordError(error)) {
      return this.finishFailed([line])
    }
    const stop = this.countFailure([line])
    if (stop !== null) {
      return stop
    }
    this.step = { id: "password" }
    const label =
      this.op === "join" ? "security.password.ask.invitePassword" : "security.password.ask.password"
    return dialogueContinue([line], this.secret(label))
  }

  private async onRepeat(current: string | null, first: string, value: string): Promise<DialogueTurn> {
    if (first !== value) {
      const mismatch = this.t("security.password.mismatch")
      const stop = this.countFailure([mismatch])
      if (stop !== null) {
        return stop
      }
      this.step = { id: "new", current }
      return dialogueContinue([mismatch], this.secret("security.password.ask.newPassword"))
    }
    if (current === null) {
      const created = await this.svc.createVault(first)
      if (created.ok === false) {
        return this.retryNew(created.error, null, created.keyGen)
      }
      const lines = [this.t("security.password.set.done")]
      lines.push(
        this.afterReset ? this.t("security.password.reset.after") : this.t("security.password.set.next")
      )
      return this.finishDone(lines)
    }
    const changed = await this.svc.changeVaultPassword(current, first)
    if (changed.ok === false) {
      return this.retryNew(changed.error, current, changed.keyGen)
    }
    return this.finishDone([this.t("security.password.change.done")])
  }

  private retryNew(error: VaultActionError, current: string | null, keyGen?: number): DialogueTurn {
    const line = this.errorLine(error, keyGen)
    if (!isRetryablePasswordError(error)) {
      return this.finishFailed([line])
    }
    const stop = this.countFailure([line])
    if (stop !== null) {
      return stop
    }
    if (error === "crypto" && current !== null) {
      this.step = { id: "current" }
      return dialogueContinue([line], this.secret("security.password.ask.current"))
    }
    this.step = { id: "new", current }
    return dialogueContinue([line], this.secret("security.password.ask.newPassword"))
  }
}

export function createPasswordDialogue(
  op: PasswordOpName,
  minutes: ApprovalSessionMinutes | null,
  services: PasswordServices,
  text: PasswordText
): DialogueFlow {
  return new PasswordDialogue(op, minutes, services, text)
}
