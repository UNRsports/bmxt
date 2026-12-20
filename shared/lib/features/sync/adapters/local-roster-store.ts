import { sealAndStoreRoster } from "../../security/host/security-ops.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import { loadFamilyMembership } from "../device/family-membership"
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
 * EN: Stored with a MAC under the vault grants key while unlocked (BMXt-gate, todo §38.F); an
 *     unsealed roster makes every sender `unknown` to the gate.
 * JA: 解錠中は金庫の grants 鍵で MAC を付けて保存する（BMXt-gate、todo §38.F）。封印の無い名簿では
 *     gate はどの送り主も `unknown` として扱う。
 */
export async function saveLocalRoster(doc: SyncRosterDocument): Promise<void> {
  await sealAndStoreRoster(doc)
}

export async function upsertLocalRosterMember(member: SyncRosterMember): Promise<SyncRosterDocument> {
  const membership = await loadFamilyMembership()
  const device = await loadOrCreateDeviceIdentity()
  const familyId = membership?.familyId ?? member.familyId
  const prev = await loadLocalRoster()
  const baseMembers = prev && prev.familyId === familyId ? prev.members : []
  const others = baseMembers.filter((m) => m.deviceId !== member.deviceId)
  const previous = baseMembers.find((m) => m.deviceId === member.deviceId)
  let incoming: SyncRosterMember = member
  // EN: Mesh announces carry no browser kind; "unknown" must not erase a recorded one.
  if (member.browser === "unknown" && previous !== undefined && previous.browser !== "unknown") {
    incoming = { ...member, browser: previous.browser }
  }
  const self: SyncRosterMember = {
    deviceId: device.deviceId,
    displayName: device.displayName,
    browser: device.browser,
    familyId,
    updatedAt: new Date().toISOString(),
    endpointHint: null
  }
  const withoutSelf = others.filter((m) => m.deviceId !== self.deviceId)
  const merged = [...withoutSelf, member.deviceId === self.deviceId ? self : incoming, self].filter(
    (m, index, arr) => arr.findIndex((x) => x.deviceId === m.deviceId) === index
  )
  const doc: SyncRosterDocument = {
    version: 1,
    familyId,
    members: merged.sort((a, b) => a.deviceId.localeCompare(b.deviceId)),
    updatedAt: new Date().toISOString()
  }
  await saveLocalRoster(doc)
  return doc
}
