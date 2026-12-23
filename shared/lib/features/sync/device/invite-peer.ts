/**
 * EN: Record the inviting device after a `bmxt-inv2.` join completes in the vault panel (todo §36).
 * JA: 金庫パネルで `bmxt-inv2.` の参加が完了したあと、招待元の端末を記録する（todo §36）。
 */

import { clipUtf8, toWellFormedText } from "../../format/utf8-text.ts"
import type { JoinedPeer } from "../../security/index.ts"
import { createManualDiscoveryStabilizer } from "../adapters/manual-discovery.ts"
import { upsertLocalRosterMember } from "../adapters/local-roster-store.ts"

/** EN: Same as Rust `DISPLAY_NAME_MAX_BYTES` in `bmxt-vault/src/invite.rs`. */
const MAX_NAME_BYTES = 384

export async function rememberInvitePeer(plain: JoinedPeer): Promise<void> {
  const name = clipUtf8(toWellFormedText(plain.fromDisplayName.trim()), MAX_NAME_BYTES)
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
