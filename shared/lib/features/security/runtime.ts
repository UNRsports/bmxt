/**
 * EN: Per-window security runtime: one hold store, one active gate (installed by the bus).
 * JA: ウィンドウ単位のセキュリティ実行環境（保留ストア 1 つ · バスが登録する gate 1 つ）。
 */

import { loadRemoteNavSettings } from "../sync/bus/remote-nav-settings.ts"
import type { SyncBusCommand } from "../sync/types.ts"
import { recordAuditEvent } from "./audit/audit-store.ts"
import { authorizeGateAction } from "./gate/authorize.ts"
import { createSecurityGate, type SecurityGate } from "./gate/gate.ts"
import { resolveSenderInfo } from "./gate/sender-info.ts"
import { createHoldStore, type HoldStore } from "./hold/hold-store.ts"
import { loadPeerGrants } from "./peer-grants/peer-grants-store.ts"
import type { SecurityGrantDuration, SecurityPolicyState } from "./policy/policy-glue.ts"
import { loadWindowGrants, setWindowGrant } from "./window-grant/window-grant-store.ts"

const holdStore: HoldStore = createHoldStore()
let activeGate: SecurityGate | null = null

export function getHoldStore(): HoldStore {
  return holdStore
}

export async function loadSecurityPolicyState(nowMs: number): Promise<SecurityPolicyState> {
  const [nav, peerGrants, windowGrants] = await Promise.all([
    loadRemoteNavSettings(),
    loadPeerGrants(),
    loadWindowGrants(nowMs)
  ])
  return {
    remoteNavAccept: nav.accept,
    peerGrants: Object.entries(peerGrants).map(([deviceId, g]) => ({ deviceId, ...g })),
    windowGrants: Object.entries(windowGrants).map(([deviceId, g]) => ({ deviceId, ...g }))
  }
}

export type InstallSecurityGateDeps = {
  selfId: () => Promise<string>
  reply: (to: string, command: SyncBusCommand) => Promise<void>
  notify: (to: string, command: SyncBusCommand) => Promise<void>
}

/** EN: Called once by the command bus of this window; replaces any earlier gate. */
export function installSecurityGate(deps: InstallSecurityGateDeps): SecurityGate {
  if (activeGate !== null) {
    activeGate.dispose()
  }
  activeGate = createSecurityGate({
    store: holdStore,
    selfId: deps.selfId,
    reply: deps.reply,
    notify: deps.notify,
    senderInfo: resolveSenderInfo,
    loadState: loadSecurityPolicyState,
    saveWindowGrant: async (deviceId, expiresAtMs, nowMs) => {
      await setWindowGrant(deviceId, { expiresAtMs }, nowMs)
    },
    authorize: (action) => authorizeGateAction(action, Date.now()),
    audit: (event) => {
      void recordAuditEvent(event)
    }
  })
  return activeGate
}

/**
 * EN: UI click handlers only. BMXt-gate authorizes inside `approve` / `deny` (approval required to
 *     approve; refusing is always allowed). `grant` is ignored for senders without a window option.
 * JA: UI のクリック専用。承認の要否は BMXt-gate が `approve` / `deny` の中で判定する。
 */
export async function approveHeldRequest(
  holdId: string,
  grant: SecurityGrantDuration | null
): Promise<boolean> {
  if (activeGate === null) {
    return false
  }
  return activeGate.approve(holdId, grant)
}

export async function denyHeldRequest(holdId: string): Promise<boolean> {
  if (activeGate === null) {
    return false
  }
  return activeGate.deny(holdId)
}
