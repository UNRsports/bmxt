/**
 * EN: BMXt-gate host I/O (todo §38.E–H): read the raw stored values Rust interprets, and write the
 *     slots Rust tells it to. No value is interpreted here — absent keys stay absent, everything
 *     else is passed through unchanged.
 * JA: BMXt-gate のホスト側の入出力（todo §38.E–H）。Rust が解釈する生の保存値を読み、Rust が指示した
 *     保存先へ書くだけ。ここでは値を解釈しない（無いキーは無いまま、それ以外はそのまま渡す）。
 */

import {
  SECURITY_AUDIT_KEY,
  SECURITY_GRANT_ALERT_KEY,
  SECURITY_PEER_GRANTS_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SECURITY_WINDOW_GRANTS_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY,
  SYNC_REMOTE_NAV_KEY,
  SYNC_ROSTER_STORAGE_KEY
} from "../../extension-storage/keys.ts"
import { bytesToBase64Url, randomBytes } from "../../sync/crypto/bytes.ts"

/** EN: Same field names as Rust `bmxt_gate::Snapshot`; `undefined` = key absent. */
export type SecuritySnapshot = {
  selfId: string
  legacyMembership: boolean
  vaultRecord?: unknown
  unlocked?: unknown
  roster?: unknown
  peerGrants?: unknown
  windowGrants?: unknown
  audit?: unknown
  grantAlert?: unknown
  remoteNav?: unknown
}

/** EN: Storage slots named by Rust store effects. */
export type SecurityStoreSlot = "audit" | "peer_grants" | "window_grants" | "roster" | "grant_alert"

type SlotTarget = { area: "local" | "session"; key: string }

const SLOT_TARGETS: Record<SecurityStoreSlot, SlotTarget> = {
  audit: { area: "local", key: SECURITY_AUDIT_KEY },
  peer_grants: { area: "local", key: SECURITY_PEER_GRANTS_KEY },
  window_grants: { area: "session", key: SECURITY_WINDOW_GRANTS_KEY },
  roster: { area: "local", key: SYNC_ROSTER_STORAGE_KEY },
  grant_alert: { area: "session", key: SECURITY_GRANT_ALERT_KEY }
}

export const SECURITY_STORE_SLOTS: readonly SecurityStoreSlot[] = [
  "audit",
  "peer_grants",
  "window_grants",
  "roster",
  "grant_alert"
]

const LOCAL_KEYS = [
  SYNC_FAMILY_MEMBERSHIP_KEY,
  SECURITY_VAULT_KEY,
  SYNC_ROSTER_STORAGE_KEY,
  SECURITY_PEER_GRANTS_KEY,
  SECURITY_AUDIT_KEY,
  SYNC_REMOTE_NAV_KEY
]

const SESSION_KEYS = [SECURITY_UNLOCKED_KEY, SECURITY_WINDOW_GRANTS_KEY, SECURITY_GRANT_ALERT_KEY]

function sessionArea(): chrome.storage.StorageArea | null {
  if (typeof chrome === "undefined" || chrome.storage?.session === undefined) {
    return null
  }
  return chrome.storage.session
}

function areaOf(name: "local" | "session"): chrome.storage.StorageArea | null {
  return name === "local" ? chrome.storage.local : sessionArea()
}

export async function readSecuritySnapshot(selfId: string): Promise<SecuritySnapshot> {
  const session = sessionArea()
  const [local, sess] = await Promise.all([
    chrome.storage.local.get(LOCAL_KEYS),
    session === null ? Promise.resolve({} as Record<string, unknown>) : session.get(SESSION_KEYS)
  ])
  return {
    selfId,
    legacyMembership: local[SYNC_FAMILY_MEMBERSHIP_KEY] !== undefined,
    vaultRecord: local[SECURITY_VAULT_KEY],
    unlocked: sess[SECURITY_UNLOCKED_KEY],
    roster: local[SYNC_ROSTER_STORAGE_KEY],
    peerGrants: local[SECURITY_PEER_GRANTS_KEY],
    windowGrants: sess[SECURITY_WINDOW_GRANTS_KEY],
    audit: local[SECURITY_AUDIT_KEY],
    grantAlert: sess[SECURITY_GRANT_ALERT_KEY],
    remoteNav: local[SYNC_REMOTE_NAV_KEY]
  }
}

/** EN: `value === null` removes the slot. */
export async function writeSecuritySlot(slot: SecurityStoreSlot, value: unknown): Promise<void> {
  const target = SLOT_TARGETS[slot]
  const area = areaOf(target.area)
  if (area === null) {
    return
  }
  if (value === null) {
    await area.remove(target.key)
    return
  }
  await area.set({ [target.key]: value })
}

let chain: Promise<unknown> = Promise.resolve()

/**
 * EN: Serialize read → decide → write across every BMXt-gate operation in this context, so two
 *     steps never decide on the same snapshot and overwrite each other.
 * JA: このコンテキストの BMXt-gate 処理すべてで「読む → 決める → 書く」を直列化し、同じ保存値で
 *     判断した 2 つの処理が上書きし合わないようにする。
 */
export function runSecurityExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task)
  chain = next.catch(() => undefined)
  return next
}

/** EN: 32 random bytes (base64url) for ids Rust derives in one step. */
export function securityEntropyB64(): string {
  return bytesToBase64Url(randomBytes(32))
}
