import { upsertRosterMemberOp, type RosterUpsertStatus } from "../../security/host/security-ops.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import type { SyncRosterDocument, SyncRosterMember } from "../types"
import { SYNC_ROSTER_STORAGE_KEY } from "../workdir/storage-keys"

function isRosterDocument(value: unknown): value is SyncRosterDocument {
  if (value === null || typeof value !== "object") {
    return false
  }
  const o = value as Record<string, unknown>
  return o.version === 1 && typeof o.familyId === "string" && Array.isArray(o.members)
}

/**
 * EN: Family roster in chrome.storage.local (replaces FSA roster.json).
 * JA: Family 名簿を chrome.storage.local に保持（FSA roster.json の代替）。
 */
export async function loadLocalRoster(): Promise<SyncRosterDocument | null> {
  const stored = await chrome.storage.local.get(SYNC_ROSTER_STORAGE_KEY)
  const raw = stored[SYNC_ROSTER_STORAGE_KEY]
  if (!isRosterDocument(raw)) {
    return null
  }
  return raw
}

/**
 * EN: Record a member and this device in the roster. The merge (which recorded browser kinds
 *     survive, the Family id, ordering) and the MAC are decided by Rust (`bmxt-gate`, todo
 *     §38.K); this only passes this device's identity and the member through.
 * JA: 端末と自端末を名簿に記録する。結合（残すブラウザの種類 · Family ID · 並び）と MAC は Rust
 *     （`bmxt-gate`、todo §38.K）が決める。ここは自端末の情報と端末をそのまま渡すだけ。
 */
export async function upsertLocalRosterMember(member: SyncRosterMember): Promise<RosterUpsertStatus> {
  const device = await loadOrCreateDeviceIdentity()
  return upsertRosterMemberOp(
    { deviceId: device.deviceId, displayName: device.displayName, browser: device.browser },
    member
  )
}
