/**
 * EN: Time-limited mutate grants for browser senders (chrome.storage.session).
 *     Only a click on the hold prompt creates one; nothing on the wire can. The stored map carries a
 *     MAC under the vault's grants key (todo §36 V6): locked or mismatching → no grants.
 * JA: ブラウザ送信元向けの期限付き書き換え許可（chrome.storage.session）。
 *     作成は保留プロンプトのクリックのみ。ワイヤ経由では作れない。保存する map には金庫の grants 鍵による
 *     MAC を付ける（todo §36 V6）。ロック中や不一致なら許可なし。
 */

import { SECURITY_WINDOW_GRANTS_KEY } from "../../extension-storage/keys.ts"
import {
  currentGrantsKey,
  macGrantsWithKey,
  reportGrantMismatch,
  verifyGrantsWithKey,
  verifyStoredGrants
} from "../grant-mac/grant-mac.ts"
import type { SecurityWindowGrant } from "../policy/policy-glue.ts"

export type WindowGrantMap = Record<string, SecurityWindowGrant>

const WINDOW_GRANTS_DOC_VERSION = 2

type WindowGrantsDocument = {
  v: 2
  grants: WindowGrantMap
  mac: string
}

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

function storedParts(raw: unknown): { grants: Record<string, unknown>; mac: unknown } | null {
  if (raw === undefined) {
    return { grants: {}, mac: undefined }
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const doc = raw as Record<string, unknown>
  if (doc.v !== WINDOW_GRANTS_DOC_VERSION || doc.grants === null || typeof doc.grants !== "object" || Array.isArray(doc.grants)) {
    return null
  }
  return { grants: doc.grants as Record<string, unknown>, mac: doc.mac }
}

/**
 * EN: Verified, unexpired grants; `{}` while the vault is locked or when the MAC does not match.
 *     The MAC covers the stored map (expired entries included), so pruning never breaks it.
 * JA: 検証済みで期限内の許可。ロック中や MAC 不一致なら `{}`。MAC は保存された map 全体（期限切れを含む）に
 *     かかるため、期限切れの除外で壊れない。
 */
export async function loadWindowGrants(nowMs: number): Promise<WindowGrantMap> {
  const area = sessionArea()
  if (area === null) {
    return {}
  }
  if ((await currentGrantsKey()) === null) {
    return {}
  }
  const stored = await area.get(SECURITY_WINDOW_GRANTS_KEY)
  const parts = storedParts(stored[SECURITY_WINDOW_GRANTS_KEY])
  if (parts === null) {
    await reportGrantMismatch("window")
    return {}
  }
  const verdict = await verifyStoredGrants("window", parts.grants, parts.mac)
  if (verdict === "locked") {
    return {}
  }
  if (verdict === "mismatch") {
    await reportGrantMismatch("window")
    return {}
  }
  return normalizeWindowGrants(parts.grants, nowMs)
}

async function saveWindowGrantsWithKey(grantsKey: string, map: WindowGrantMap): Promise<boolean> {
  const area = sessionArea()
  if (area === null) {
    return false
  }
  const mac = await macGrantsWithKey(grantsKey, "window", map)
  if (mac === null) {
    return false
  }
  const doc: WindowGrantsDocument = { v: WINDOW_GRANTS_DOC_VERSION, grants: map, mac }
  await area.set({ [SECURITY_WINDOW_GRANTS_KEY]: doc })
  return true
}

/** EN: Returns false while the vault is locked (no grants key to MAC with). */
export async function setWindowGrant(
  deviceId: string,
  grant: SecurityWindowGrant,
  nowMs: number
): Promise<boolean> {
  if (!isDeviceId(deviceId)) {
    return false
  }
  const grantsKey = await currentGrantsKey()
  if (grantsKey === null) {
    return false
  }
  const current = await loadWindowGrants(nowMs)
  current[deviceId] = grant
  return saveWindowGrantsWithKey(grantsKey, current)
}

/**
 * EN: Revoke one grant. While locked every grant is already inactive; the stored entry is then
 *     dropped together with the rest (cleared) so it cannot come back after unlock.
 * JA: 1 件の許可を取り消す。ロック中はどの許可も無効のため、保存分をまとめて消して解錠後に戻らないようにする。
 */
export async function revokeWindowGrant(deviceId: string, nowMs: number): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  const grantsKey = await currentGrantsKey()
  if (grantsKey === null) {
    await area.remove(SECURITY_WINDOW_GRANTS_KEY)
    return
  }
  const current = await loadWindowGrants(nowMs)
  if (!(deviceId in current)) {
    return
  }
  delete current[deviceId]
  await saveWindowGrantsWithKey(grantsKey, current)
}

/** EN: Re-MAC after a password change; grants failing the previous key are dropped. */
export async function rekeyWindowGrants(previousGrantsKey: string, nextGrantsKey: string, nowMs: number): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  const stored = await area.get(SECURITY_WINDOW_GRANTS_KEY)
  const parts = storedParts(stored[SECURITY_WINDOW_GRANTS_KEY])
  if (parts === null || Object.keys(parts.grants).length === 0) {
    return
  }
  const valid = await verifyGrantsWithKey(previousGrantsKey, "window", parts.grants, parts.mac)
  await saveWindowGrantsWithKey(nextGrantsKey, valid ? normalizeWindowGrants(parts.grants, nowMs) : {})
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
