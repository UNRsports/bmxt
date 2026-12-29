/**
 * EN: Runs one approval picker prompt step: reads the held view and the approval session end,
 *     calls the Rust step, hands its action (if any) to the gate, and reports the gate's answer
 *     back to Rust. The picker prompt is the only caller; nothing here is reachable from the main
 *     prompt, compound lines, door, MCP or peers.
 * JA: 承認 picker プロンプトの 1 手を実行する。保留の表示と承認の期限を読み、Rust を呼び、返された操作を
 *     gate へ渡し、gate の答えを Rust へ返す。呼び出し元は picker のプロンプトだけ。
 */

import {
  ensureBmxtCore,
  wasmSecurityHoldPromptCandidates,
  wasmSecurityHoldPromptStep
} from "../../bmxt-core/wasm-host.ts"
import {
  approveHeldRequest,
  denyHeldRequest,
  engageHeldRequest,
  getHoldStore,
  notifyVaultChanged,
  releaseHeldRequest
} from "../runtime.ts"
import { openApprovalSession } from "../vault/vault-actions.ts"
import { loadVaultStatus } from "../vault/vault-store.ts"
import {
  decodeHoldPromptCandidates,
  decodeHoldPromptReply,
  holdPromptContextJson,
  holdPromptEventJson,
  type HoldPromptAction,
  type HoldPromptCandidate,
  type HoldPromptEvent,
  type HoldPromptLine,
  type HoldPromptReply
} from "./hold-prompt.ts"

export type HoldPromptOutcome = {
  state: string
  lines: HoldPromptLine[]
  ask: string
  /** EN: Show a masked field for the next input (never echoed, never kept in history). */
  secret: boolean
}

const FAILED_LINE: HoldPromptLine = {
  key: "security.vault.error.generic",
  params: { code: "hold_prompt" }
}

async function approvalExpiry(): Promise<number | null> {
  const status = await loadVaultStatus()
  if (status.kind !== "unlocked") {
    return null
  }
  return status.approvalExpiresAtMs
}

async function stepOnce(state: string, event: HoldPromptEvent, selectedHoldId: string | null) {
  await ensureBmxtCore()
  const context = holdPromptContextJson(getHoldStore().list(), selectedHoldId, await approvalExpiry())
  return decodeHoldPromptReply(
    wasmSecurityHoldPromptStep(state, holdPromptEventJson(event), context, Date.now())
  )
}

/** EN: Candidate menu for a prompt state (Rust decides; empty on any failure). */
export async function loadHoldPromptCandidates(state: string): Promise<HoldPromptCandidate[]> {
  try {
    await ensureBmxtCore()
    return decodeHoldPromptCandidates(wasmSecurityHoldPromptCandidates(state))
  } catch {
    return []
  }
}

/** EN: Request whose clock this window's picker dialogue stopped (restarted on any way out). */
let engagedHoldId: string | null = null

async function releaseEngaged(): Promise<void> {
  const holdId = engagedHoldId
  engagedHoldId = null
  if (holdId === null) {
    return
  }
  try {
    await releaseHeldRequest(holdId)
  } catch (err) {
    console.warn("[bmxt-security] hold clock restart failed", err)
  }
}

/** EN: Stop / restart the clock of the request a turn names (best effort; Rust decides). */
async function applyClock(turn: Pick<HoldPromptReply, "engage" | "release">): Promise<void> {
  if (turn.release !== null) {
    if (engagedHoldId === turn.release) {
      await releaseEngaged()
    } else {
      try {
        await releaseHeldRequest(turn.release)
      } catch (err) {
        console.warn("[bmxt-security] hold clock restart failed", err)
      }
    }
  }
  if (turn.engage !== null) {
    if (engagedHoldId !== null && engagedHoldId !== turn.engage) {
      await releaseEngaged()
    }
    engagedHoldId = turn.engage
    try {
      await engageHeldRequest(turn.engage)
    } catch (err) {
      console.warn("[bmxt-security] hold clock stop failed", err)
    }
  }
}

/**
 * EN: The picker closed or its prompt state was dropped: end the dialogue's clock stop.
 * JA: picker が閉じた · プロンプト状態を捨てたときに、対話で止めた時計を再開する。
 */
export async function endHoldPromptDialogue(): Promise<void> {
  await releaseEngaged()
}

/** EN: Carry out the action Rust returned and build the `result` event for it. */
async function perform(action: HoldPromptAction, password: string | null): Promise<HoldPromptEvent> {
  if (action.kind === "open_session") {
    if (password === null || password.length === 0) {
      return { kind: "result", action: "session", accepted: false, error: "bad_input" }
    }
    try {
      const opened = await openApprovalSession(password, action.minutes)
      if ("error" in opened) {
        return { kind: "result", action: "session", accepted: false, error: opened.error }
      }
      await notifyVaultChanged()
      return { kind: "result", action: "session", accepted: opened.ok, error: null }
    } catch {
      return { kind: "result", action: "session", accepted: false, error: "io" }
    }
  }
  let accepted = false
  try {
    accepted =
      action.kind === "approve"
        ? await approveHeldRequest(action.holdId, action.grant, action.confirm)
        : await denyHeldRequest(action.holdId)
  } catch {
    accepted = false
  }
  return { kind: "result", action: action.kind, accepted }
}

/**
 * EN: A failed step returns to the idle prompt (fresh state) with an error line; nothing runs.
 *     `password` is the masked field's value for a `secret` event (otherwise `null`); it is used
 *     only for the `open_session` action Rust returns and is never stored or logged.
 */
export async function runHoldPromptStep(
  state: string,
  event: HoldPromptEvent,
  selectedHoldId: string | null,
  idleAsk: string,
  password: string | null = null
): Promise<HoldPromptOutcome> {
  const failed: HoldPromptOutcome = { state: "", lines: [FAILED_LINE], ask: idleAsk, secret: false }
  let first
  try {
    first = await stepOnce(state, event, selectedHoldId)
  } catch {
    first = null
  }
  if (first === null) {
    await releaseEngaged()
    return failed
  }
  const action = first.action
  if (action === null) {
    await applyClock(first)
    return { state: first.state, lines: first.lines, ask: first.ask, secret: first.secret }
  }
  const result = await perform(action, event.kind === "secret" ? password : null)
  await applyClock(first)
  let second
  try {
    second = await stepOnce(first.state, result, selectedHoldId)
  } catch {
    second = null
  }
  if (second === null || second.action !== null) {
    await releaseEngaged()
    return { state: "", lines: [...first.lines, FAILED_LINE], ask: idleAsk, secret: false }
  }
  await applyClock(second)
  return {
    state: second.state,
    lines: [...first.lines, ...second.lines],
    ask: second.ask,
    secret: second.secret
  }
}
