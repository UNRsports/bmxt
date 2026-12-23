/**
 * EN: Family membership view over the password vault (todo §36). The Family seed exists only
 *     while the vault is unlocked (`chrome.storage.session`); locked / legacy / no vault → null,
 *     so sync stays stopped until a human unlocks.
 * JA: パスワード金庫から見た Family 参加情報（todo §36）。Family 鍵は解錠中
 *     （`chrome.storage.session`）にだけ存在し、ロック中 · 旧データ · 金庫なしは null（人が解錠するまで同期しない）。
 */

import { ensureFamilyInVault, issueInviteCode } from "../../security/vault/vault-actions.ts"
import { loadTrustedUnlockedState, loadVaultRecord } from "../../security/vault/vault-store.ts"
import type { SyncFamilyMembership } from "../types"
import { loadOrCreateDeviceIdentity } from "./device-identity.ts"

export async function loadFamilyMembership(): Promise<SyncFamilyMembership | null> {
  const unlocked = await loadTrustedUnlockedState()
  if (unlocked === null || unlocked.familyId === null || unlocked.seedB64 === null) {
    return null
  }
  const record = await loadVaultRecord()
  const joinedAt =
    record !== null && record.joinedAt.length > 0 ? record.joinedAt : new Date(unlocked.unlockedAt).toISOString()
  return {
    familyId: unlocked.familyId,
    seedB64: unlocked.seedB64,
    createdAt: joinedAt,
    joinedAt
  }
}

/** EN: Create a Family inside the unlocked vault when it has none; null while locked. */
export async function createFamilyMembership(): Promise<SyncFamilyMembership | null> {
  const ensured = await ensureFamilyInVault()
  if (ensured.ok === false) {
    return null
  }
  return loadFamilyMembership()
}

/** EN: `bmxt-inv2.` invite for this device, or null while locked / without a Family. */
export async function buildInviteForLocalDevice(): Promise<string | null> {
  const device = await loadOrCreateDeviceIdentity()
  const issued = await issueInviteCode({ deviceId: device.deviceId, displayName: device.displayName })
  if (issued.ok === false) {
    return null
  }
  return issued.code
}
