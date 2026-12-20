/**
 * EN: Record the inviting device after a `bmxt-inv2.` join completes in the vault panel (todo §36).
 * JA: 金庫パネルで `bmxt-inv2.` の参加が完了したあと、招待元の端末を記録する（todo §36）。
 */

import type { InvitePlain } from "../../security/index.ts"
import { createManualDiscoveryStabilizer } from "../adapters/manual-discovery.ts"
import { upsertLocalRosterMember } from "../adapters/local-roster-store.ts"

const MAX_NAME_CHARS = 128

export async function rememberInvitePeer(plain: InvitePlain): Promise<void> {
  const name = plain.fromDisplayName.trim().slice(0, MAX_NAME_CHARS)
  const displayName = name.length > 0 ? name : plain.fromDeviceId
  const now = new Date().toISOString()
  await createManualDiscoveryStabilizer().rememberManual({
    deviceId: plain.fromDeviceId,
    displayName,
    familyId: plain.familyId,
    endpointHint: null,
    discoveredAt: now,
    source: "manual"
  })
  await upsertLocalRosterMember({
    deviceId: plain.fromDeviceId,
    displayName,
    browser: "unknown",
    familyId: plain.familyId,
    updatedAt: now,
    endpointHint: null
  })
}
