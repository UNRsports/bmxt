/**
 * EN: Runs one approval picker prompt step: reads the held view and the approval session end,
 *     calls the Rust step, hands its action (if any) to the gate, and reports the gate's answer
 *     back to Rust. The picker prompt is the only caller; nothing here is reachable from the main
 *     prompt, compound lines, door, MCP or peers.
 * JA: 承認 picker プロンプトの 1 手を実行する。保留の表示と承認の期限を読み、Rust を呼び、返された操作を
 *     gate へ渡し、gate の答えを Rust へ返す。呼び出し元は picker のプロンプトだけ。
 */

import { ensureBmxtCore, wasmSecurityHoldPromptStep } from "../../bmxt-core/wasm-host.ts"
import { approveHeldRequest, denyHeldRequest, getHoldStore } from "../runtime.ts"
import { loadVaultStatus } from "../vault/vault-store.ts"
import {
  decodeHoldPromptReply,
  holdPromptContextJson,
  holdPromptEventJson,
  type HoldPromptEvent,
  type HoldPromptLine
} from "./hold-prompt.ts"

export type HoldPromptOutcome = {
  state: string
  lines: HoldPromptLine[]
  ask: string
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

/** EN: A failed step returns to the idle prompt (fresh state) with an error line; nothing runs. */
export async function runHoldPromptStep(
  state: string,
  event: HoldPromptEvent,
  selectedHoldId: string | null,
  idleAsk: string
): Promise<HoldPromptOutcome> {
  const failed: HoldPromptOutcome = { state: "", lines: [FAILED_LINE], ask: idleAsk }
  let first
  try {
    first = await stepOnce(state, event, selectedHoldId)
  } catch {
    return failed
  }
  if (first === null) {
    return failed
  }
  const action = first.action
  if (action === null) {
    return { state: first.state, lines: first.lines, ask: first.ask }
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
  let second
  try {
    second = await stepOnce(first.state, { kind: "result", action: action.kind, accepted }, selectedHoldId)
  } catch {
    return { state: "", lines: [...first.lines, FAILED_LINE], ask: idleAsk }
  }
  if (second === null || second.action !== null) {
    return { state: "", lines: [...first.lines, FAILED_LINE], ask: idleAsk }
  }
  return { state: second.state, lines: [...first.lines, ...second.lines], ask: second.ask }
}
