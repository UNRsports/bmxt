/**
 * EN: BMXt-gate authorization of permission-changing human actions (todo §38). The host only
 *     collects the key / approval state; the decision is `bmxt-security::authorize`.
 * JA: 権限を変える人の操作の BMXt-gate 判定（todo §38）。ホストは鍵と承認の状態を集めるだけで、
 *     判定は `bmxt-security::authorize` が行う。
 */

import {
  securityAuthorize,
  type SecurityAuthorizeResult,
  type SecurityGateAction
} from "../policy/policy-glue.ts"
import { loadTrustedUnlockedState } from "../vault/vault-store.ts"

export async function authorizeGateAction(
  action: SecurityGateAction,
  nowMs: number
): Promise<SecurityAuthorizeResult> {
  const unlocked = await loadTrustedUnlockedState()
  return securityAuthorize(
    {
      action,
      keyOpen: unlocked !== null,
      approvalExpiresAtMs: unlocked === null ? null : unlocked.approvalExpiresAtMs
    },
    nowMs
  )
}
