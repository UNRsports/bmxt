/**
 * EN: Per-window security runtime: the opaque Rust gate state, the held-request view, and the one
 *     active gate (installed by the bus).
 * JA: ウィンドウ単位のセキュリティ実行環境（Rust の不透明な gate 状態 · 保留表示 · バスが登録する
 *     gate 1 つ）。
 */

import type { SyncBusCommand } from "../sync/types.ts"
import {
  createSecurityGate,
  type GateStateCell,
  type HeldExecute,
  type SecurityGate
} from "./gate/gate.ts"
import { createHeldViewStore, type HeldViewStore } from "./hold/held-view.ts"
import type { SecurityGrantDuration } from "./policy/policy-glue.ts"

const heldViews: HeldViewStore = createHeldViewStore()
let gateStateText = ""
const gateState: GateStateCell = {
  get: () => gateStateText,
  set: (next) => {
    gateStateText = next
  }
}
let activeGate: SecurityGate | null = null

export function getHoldStore(): HeldViewStore {
  return heldViews
}

export type InstallSecurityGateDeps = {
  selfId: () => Promise<string>
  reply: (to: string, command: SyncBusCommand) => Promise<void>
  notify: (to: string, command: SyncBusCommand) => Promise<void>
  execute: HeldExecute
}

/** EN: Called once by the command bus of this window; replaces any earlier gate. */
export function installSecurityGate(deps: InstallSecurityGateDeps): SecurityGate {
  if (activeGate !== null) {
    activeGate.dispose()
  }
  activeGate = createSecurityGate({
    selfId: deps.selfId,
    reply: deps.reply,
    notify: deps.notify,
    execute: deps.execute,
    onView: (holds) => heldViews.publish(holds),
    state: gateState
  })
  return activeGate
}

/**
 * EN: Approval picker prompt only (the action comes from the Rust prompt step). Rust authorizes
 *     inside the gate step (confirmation code and approval session required to approve; refusing
 *     is always allowed). `grant` is ignored for senders without a window option.
 * JA: 承認 picker のプロンプト専用（操作は Rust のプロンプト処理が返す）。gate 内で Rust が判定する
 *     （承認には確認用の符号と承認セッションが必要、拒否は常に可）。
 */
export async function approveHeldRequest(
  holdId: string,
  grant: SecurityGrantDuration | null,
  confirm: string
): Promise<boolean> {
  if (activeGate === null) {
    return false
  }
  return activeGate.approve(holdId, grant, confirm)
}

export async function denyHeldRequest(holdId: string): Promise<boolean> {
  if (activeGate === null) {
    return false
  }
  return activeGate.deny(holdId)
}

/**
 * EN: Approval picker prompt only: a dialogue on `holdId` started / ended. Rust stops the clock
 *     only for requests whose sender waits longer on `hold_notice` `paused`.
 * JA: 承認 picker のプロンプト専用。`holdId` の対話の開始 / 終了。時計を止めるのは、送信側が
 *     `paused` で待ち時間を延ばす要求だけ（Rust が判定）。
 */
export async function engageHeldRequest(holdId: string): Promise<void> {
  if (activeGate === null) {
    return
  }
  await activeGate.engage(holdId)
}

export async function releaseHeldRequest(holdId: string): Promise<void> {
  if (activeGate === null) {
    return
  }
  await activeGate.release(holdId)
}
