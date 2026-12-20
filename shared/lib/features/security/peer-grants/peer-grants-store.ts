/**
 * EN: Per-peer persistent read grants for `dom_list` / `tab_capture` (default deny).
 *     Changed only by `sync -allow` / `sync -deny` typed on this browser.
 * JA: `dom_list` / `tab_capture` の端末別の永続許可（既定は拒否）。
 *     このブラウザで `sync -allow` / `sync -deny` を実行したときだけ変わる。
 */

import { SECURITY_PEER_GRANTS_KEY } from "../../extension-storage/keys.ts"
import type { SecurityPeerGrant } from "../policy/policy-glue.ts"

export type PeerGrantMap = Record<string, SecurityPeerGrant>

type PeerGrantsDocument = {
  version: 1
  peers: PeerGrantMap
}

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
  if (doc.version !== 1 || doc.peers === null || typeof doc.peers !== "object") {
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

export async function loadPeerGrants(): Promise<PeerGrantMap> {
  const stored = await chrome.storage.local.get(SECURITY_PEER_GRANTS_KEY)
  return normalizePeerGrants(stored[SECURITY_PEER_GRANTS_KEY])
}

async function savePeerGrants(peers: PeerGrantMap): Promise<void> {
  const doc: PeerGrantsDocument = { version: 1, peers }
  await chrome.storage.local.set({ [SECURITY_PEER_GRANTS_KEY]: doc })
}

export type PeerGrantChange = { dom?: boolean; capture?: boolean }

/** EN: Apply a change for one device; a grant with both flags off is removed. */
export async function updatePeerGrant(
  deviceId: string,
  change: PeerGrantChange
): Promise<SecurityPeerGrant> {
  if (!isGrantableDeviceId(deviceId)) {
    return { dom: false, capture: false }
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
  await savePeerGrants(current)
  return next
}
