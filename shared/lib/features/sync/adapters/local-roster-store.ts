import { upsertRosterMemberOp, type RosterUpsertStatus } from "../../security/host/security-ops.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import type { SyncRosterDocument, SyncRosterMember } from "../types"
import { SYNC_ROSTER_STORAGE_KEY } from "../workdir/storage-keys.ts"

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
  return upsertRosterMemberOp(await selfDevice(), member)
}

/**
 * EN: Record what a connected peer says about itself in `peer_announce` (browser kind, display
 *     name from `sync -setname`). Values are passed through unread; Rust keeps the recorded kind
 *     / name when they are absent or unrecognised, and stores nothing while the vault is locked.
 * JA: 接続中の peer が `peer_announce` で自分について告げた内容（ブラウザの種類 · `sync -setname` の
 *     表示名）を記録する。値は読まずにそのまま渡す。無い · 知らない値なら Rust が記録済みの値を残し、
 *     金庫がロック中なら何も保存しない。
 */
export async function recordPeerSelfAnnounce(
  deviceId: string,
  browser: string | undefined,
  displayName: string | undefined
): Promise<RosterUpsertStatus> {
  return upsertRosterMemberOp(await selfDevice(), { deviceId, browser, displayName })
}

async function selfDevice(): Promise<{ deviceId: string; displayName: string; browser: string }> {
  const device = await loadOrCreateDeviceIdentity()
  return { deviceId: device.deviceId, displayName: device.displayName, browser: device.browser }
}
