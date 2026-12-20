/**
 * EN: Per-window security runtime: one hold store, one active gate (installed by the bus).
 * JA: ウィンドウ単位のセキュリティ実行環境（保留ストア 1 つ · バスが登録する gate 1 つ）。
 */

import { loadRemoteNavSettings } from "../sync/bus/remote-nav-settings.ts"
import type { SyncBusCommand } from "../sync/types.ts"
import { createSecurityGate, type SecurityGate } from "./gate/gate.ts"
import { resolveSenderInfo } from "./gate/sender-info.ts"
import { createHoldStore, type HoldStore } from "./hold/hold-store.ts"
import { loadPeerGrants } from "./peer-grants/peer-grants-store.ts"
import type { SecurityGrantDuration, SecurityPolicyState } from "./policy/policy-glue.ts"
import { loadWindowGrants, setWindowGrant } from "./window-grant/window-grant-store.ts"
import { isApprovalSessionActive } from "./vault/vault-actions.ts"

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
    }
  })
  return activeGate
}

/** EN: UI click handlers only. `grant` is ignored for senders without a window option. */
/**
 * EN: Approve (once or with a time-limited allow) only inside an open sudo-style approval session
 *     (todo §36); the session is re-checked here, not just in the panel.
 * JA: 承認（1 回 / 期限付き許可）は sudo 式承認セッション中だけ（todo §36）。パネルだけでなくここでも再確認する。
 */
export async function approveHeldRequest(
  holdId: string,
  grant: SecurityGrantDuration | null
): Promise<boolean> {
  if (activeGate === null) {
    return false
  }
  if (!(await isApprovalSessionActive(Date.now()))) {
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
