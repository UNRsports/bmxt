/**
 * EN: In-memory peer compat adverts received via door hello / peer_announce.
 * JA: door hello / peer_announce で受け取った peer 互換広告のメモリ保持。
 */

import type { SyncDeviceId } from "../types.ts"
import type { CompatAdvert } from "./types.ts"

const byDevice = new Map<SyncDeviceId, CompatAdvert>()

export function rememberPeerCompat(
  deviceId: SyncDeviceId,
  advert: CompatAdvert
): void {
  const id = deviceId.trim()
  if (id.length === 0) {
    return
  }
  byDevice.set(id, advert)
}

export function getPeerCompat(deviceId: SyncDeviceId): CompatAdvert | null {
  const id = deviceId.trim()
  if (id.length === 0) {
    return null
  }
  return byDevice.get(id) ?? null
}

export function clearPeerCompat(deviceId: SyncDeviceId): void {
  byDevice.delete(deviceId.trim())
}

export function clearAllPeerCompat(): void {
  byDevice.clear()
}

/** EN: Test helper — replace store contents. */
export function setPeerCompatStoreForTests(
  entries: Array<{ deviceId: SyncDeviceId; advert: CompatAdvert }>
): void {
  byDevice.clear()
  for (const entry of entries) {
    rememberPeerCompat(entry.deviceId, entry.advert)
  }
}
