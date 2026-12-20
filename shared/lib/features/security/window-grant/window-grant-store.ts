/**
 * EN: Time-limited mutate grants for browser senders (chrome.storage.session).
 *     Only a click on the hold prompt creates one; nothing on the wire can.
 * JA: ブラウザ送信元向けの期限付き書き換え許可（chrome.storage.session）。
 *     作成は保留プロンプトのクリックのみ。ワイヤ経由では作れない。
 */

import { SECURITY_WINDOW_GRANTS_KEY } from "../../extension-storage/keys.ts"
import type { SecurityWindowGrant } from "../policy/policy-glue.ts"

export type WindowGrantMap = Record<string, SecurityWindowGrant>

const MAX_WINDOW_GRANTS = 64
const DEVICE_ID_MAX_CHARS = 64

function isDeviceId(value: string): boolean {
  return value.length > 0 && value.length <= DEVICE_ID_MAX_CHARS
}

export function normalizeWindowGrants(raw: unknown, nowMs: number): WindowGrantMap {
  const out: WindowGrantMap = {}
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return out
  }
  let count = 0
  for (const [deviceId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_WINDOW_GRANTS) {
      break
    }
    if (!isDeviceId(deviceId) || value === null || typeof value !== "object") {
      continue
    }
    const expires = (value as Record<string, unknown>).expiresAtMs
    if (expires === null) {
      out[deviceId] = { expiresAtMs: null }
      count += 1
    } else if (typeof expires === "number" && Number.isFinite(expires) && expires > nowMs) {
      out[deviceId] = { expiresAtMs: expires }
      count += 1
    }
  }
  return out
}

function sessionArea(): chrome.storage.StorageArea | null {
  if (typeof chrome === "undefined" || chrome.storage?.session === undefined) {
    return null
  }
  return chrome.storage.session
}

export async function loadWindowGrants(nowMs: number): Promise<WindowGrantMap> {
  const area = sessionArea()
  if (area === null) {
    return {}
  }
  const stored = await area.get(SECURITY_WINDOW_GRANTS_KEY)
  return normalizeWindowGrants(stored[SECURITY_WINDOW_GRANTS_KEY], nowMs)
}

async function saveWindowGrants(map: WindowGrantMap): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  await area.set({ [SECURITY_WINDOW_GRANTS_KEY]: map })
}

export async function setWindowGrant(
  deviceId: string,
  grant: SecurityWindowGrant,
  nowMs: number
): Promise<void> {
  if (!isDeviceId(deviceId)) {
    return
  }
  const current = await loadWindowGrants(nowMs)
  current[deviceId] = grant
  await saveWindowGrants(current)
}

export async function revokeWindowGrant(deviceId: string, nowMs: number): Promise<void> {
  const current = await loadWindowGrants(nowMs)
  if (!(deviceId in current)) {
    return
  }
  delete current[deviceId]
  await saveWindowGrants(current)
}

/** EN: Notify on any change of the session grant map. Returns unsubscribe. */
export function subscribeWindowGrants(listener: () => void): () => void {
  if (typeof chrome === "undefined" || chrome.storage?.onChanged === undefined) {
    return () => {}
  }
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void => {
    if (areaName === "session" && SECURITY_WINDOW_GRANTS_KEY in changes) {
      listener()
    }
  }
  chrome.storage.onChanged.addListener(handler)
  return () => {
    chrome.storage.onChanged.removeListener(handler)
  }
}
