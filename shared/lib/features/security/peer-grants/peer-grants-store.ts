/**
 * EN: Per-peer persistent read grants for `dom_list` / `tab_capture` (default deny).
 *     Changed only by `sync -allow` / `sync -deny` typed on this browser. The stored document
 *     carries a MAC under the vault's grants key (todo §36 V6): locked or mismatching → no grants.
 * JA: `dom_list` / `tab_capture` の端末別の永続許可（既定は拒否）。
 *     このブラウザで `sync -allow` / `sync -deny` を実行したときだけ変わる。保存文書には金庫の grants 鍵による
 *     MAC を付ける（todo §36 V6）。ロック中や不一致なら許可なし。
 */

import { SECURITY_PEER_GRANTS_KEY } from "../../extension-storage/keys.ts"
import {
  currentGrantsKey,
  macGrantsWithKey,
  reportGrantMismatch,
  verifyGrantsWithKey,
  verifyStoredGrants
} from "../grant-mac/grant-mac.ts"
import type { SecurityPeerGrant } from "../policy/policy-glue.ts"

export type PeerGrantMap = Record<string, SecurityPeerGrant>

type PeerGrantsDocument = {
  version: 2
  peers: PeerGrantMap
  mac: string
}

const PEER_GRANTS_DOC_VERSION = 2

const MAX_PEER_GRANTS = 256
const DEVICE_ID_MAX_CHARS = 64

export function isGrantableDeviceId(value: string): boolean {
  if (value.length === 0 || value.length > DEVICE_ID_MAX_CHARS) {
    return false
  }
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) {
      return false
    }
  }
  return true
}

export function normalizePeerGrants(raw: unknown): PeerGrantMap {
  const out: PeerGrantMap = {}
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return out
  }
  const doc = raw as Record<string, unknown>
  if (doc.version !== PEER_GRANTS_DOC_VERSION || doc.peers === null || typeof doc.peers !== "object") {
    return out
  }
  let count = 0
  for (const [deviceId, value] of Object.entries(doc.peers as Record<string, unknown>)) {
    if (count >= MAX_PEER_GRANTS) {
      break
    }
    if (!isGrantableDeviceId(deviceId) || value === null || typeof value !== "object") {
      continue
    }
    const v = value as Record<string, unknown>
    const grant: SecurityPeerGrant = { dom: v.dom === true, capture: v.capture === true }
    if (grant.dom || grant.capture) {
      out[deviceId] = grant
      count += 1
    }
  }
  return out
}

function storedParts(raw: unknown): { peers: Record<string, unknown>; mac: unknown } | null {
  if (raw === undefined) {
    return { peers: {}, mac: undefined }
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const doc = raw as Record<string, unknown>
  if (doc.version !== PEER_GRANTS_DOC_VERSION || doc.peers === null || typeof doc.peers !== "object" || Array.isArray(doc.peers)) {
    return null
  }
  return { peers: doc.peers as Record<string, unknown>, mac: doc.mac }
}

/** EN: Verified grants; `{}` while the vault is locked or when the MAC does not match. */
export async function loadPeerGrants(): Promise<PeerGrantMap> {
  if ((await currentGrantsKey()) === null) {
    return {}
  }
  const stored = await chrome.storage.local.get(SECURITY_PEER_GRANTS_KEY)
  const raw: unknown = stored[SECURITY_PEER_GRANTS_KEY]
  const parts = storedParts(raw)
  if (parts === null) {
    await reportGrantMismatch("peer")
    return {}
  }
  const verdict = await verifyStoredGrants("peer", parts.peers, parts.mac)
  if (verdict === "locked") {
    return {}
  }
  if (verdict === "mismatch") {
    await reportGrantMismatch("peer")
    return {}
  }
  return normalizePeerGrants(raw)
}

async function savePeerGrantsWithKey(grantsKey: string, peers: PeerGrantMap): Promise<boolean> {
  const mac = await macGrantsWithKey(grantsKey, "peer", peers)
  if (mac === null) {
    return false
  }
  const doc: PeerGrantsDocument = { version: PEER_GRANTS_DOC_VERSION, peers, mac }
  await chrome.storage.local.set({ [SECURITY_PEER_GRANTS_KEY]: doc })
  return true
}

/**
 * EN: Re-MAC after a password change (the grants key changed). Grants that do not verify under the
 *     previous key are dropped.
 * JA: パスワード変更後に MAC を付け直す（grants 鍵が変わるため）。以前の鍵で検証できない許可は捨てる。
 */
export async function rekeyPeerGrants(previousGrantsKey: string, nextGrantsKey: string): Promise<void> {
  const stored = await chrome.storage.local.get(SECURITY_PEER_GRANTS_KEY)
  const raw: unknown = stored[SECURITY_PEER_GRANTS_KEY]
  const parts = storedParts(raw)
  if (parts === null || Object.keys(parts.peers).length === 0) {
    return
  }
  const valid = await verifyGrantsWithKey(previousGrantsKey, "peer", parts.peers, parts.mac)
  await savePeerGrantsWithKey(nextGrantsKey, valid ? normalizePeerGrants(raw) : {})
}

export type PeerGrantChange = { dom?: boolean; capture?: boolean }

/**
 * EN: Apply a change for one device; a grant with both flags off is removed. Returns null while the
 *     vault is locked (no grants key to MAC with).
 * JA: 1 端末分の変更を反映する（両方 off なら削除）。ロック中は MAC の鍵が無いため null。
 */
export async function updatePeerGrant(
  deviceId: string,
  change: PeerGrantChange
): Promise<SecurityPeerGrant | null> {
  if (!isGrantableDeviceId(deviceId)) {
    return { dom: false, capture: false }
  }
  const grantsKey = await currentGrantsKey()
  if (grantsKey === null) {
    return null
  }
  const current = await loadPeerGrants()
  const prev = current[deviceId] ?? { dom: false, capture: false }
  const next: SecurityPeerGrant = {
    dom: change.dom ?? prev.dom,
    capture: change.capture ?? prev.capture
  }
  if (next.dom || next.capture) {
    current[deviceId] = next
  } else {
    delete current[deviceId]
  }
  const saved = await savePeerGrantsWithKey(grantsKey, current)
  if (!saved) {
    return null
  }
  return next
}
