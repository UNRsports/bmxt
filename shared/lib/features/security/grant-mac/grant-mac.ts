/**
 * EN: Tamper detection for stored grants (todo §36 V6). Grants carry an HMAC under the vault's
 *     `grants` sub-key (Rust `bmxt-vault`); while locked, or on a mismatch, callers treat the grants
 *     as empty (safe side). A mismatch also raises a session notice for the prompt window.
 * JA: 保存された許可情報の改ざん検知（todo §36 V6）。許可には金庫の `grants` サブ鍵による HMAC を付ける。
 *     ロック中や不一致なら許可なしとして扱い（安全側）、不一致はプロンプト窓に知らせる。
 */

import { SECURITY_GRANT_ALERT_KEY } from "../../extension-storage/keys.ts"
import { loadTrustedUnlockedState } from "../vault/vault-store.ts"
import { vaultGrantsMac, vaultGrantsVerify, type GrantScope } from "../vault/vault-wasm.ts"

export type { GrantScope }

export type GrantVerdict = "ok" | "locked" | "mismatch"

export type GrantAlert = { v: 1; scopes: GrantScope[]; detectedAtMs: number }

const MAC_RE = /^[A-Za-z0-9_-]{43}$/

export function isGrantMac(value: unknown): value is string {
  return typeof value === "string" && MAC_RE.test(value)
}

/** EN: Grants key of the unlocked vault, or null while locked / without a current vault. */
export async function currentGrantsKey(): Promise<string | null> {
  const unlocked = await loadTrustedUnlockedState()
  return unlocked === null ? null : unlocked.keys.grants
}

export async function macGrantsWithKey(
  grantsKey: string,
  scope: GrantScope,
  grants: Record<string, unknown>
): Promise<string | null> {
  const result = await vaultGrantsMac(grantsKey, scope, JSON.stringify(grants))
  if (result.ok === false) {
    return null
  }
  return result.mac
}

export async function verifyGrantsWithKey(
  grantsKey: string,
  scope: GrantScope,
  grants: Record<string, unknown>,
  mac: unknown
): Promise<boolean> {
  if (!isGrantMac(mac)) {
    return false
  }
  return vaultGrantsVerify(grantsKey, scope, JSON.stringify(grants), mac)
}

/**
 * EN: Verify a stored grant map with the current key. An empty map without a MAC is "ok" (nothing
 *     granted yet), so a fresh profile raises no alert.
 * JA: 現在の鍵で保存済みの許可を検証する。MAC の無い空の map は「許可なし」として ok（警告しない）。
 */
export async function verifyStoredGrants(
  scope: GrantScope,
  grants: Record<string, unknown>,
  mac: unknown
): Promise<GrantVerdict> {
  const key = await currentGrantsKey()
  if (key === null) {
    return "locked"
  }
  if (mac === undefined && Object.keys(grants).length === 0) {
    return "ok"
  }
  const valid = await verifyGrantsWithKey(key, scope, grants, mac)
  return valid ? "ok" : "mismatch"
}

function sessionArea(): chrome.storage.StorageArea | null {
  if (typeof chrome === "undefined" || chrome.storage?.session === undefined) {
    return null
  }
  return chrome.storage.session
}

function parseAlert(raw: unknown): GrantAlert | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const o = raw as Record<string, unknown>
  if (o.v !== 1 || !Array.isArray(o.scopes) || typeof o.detectedAtMs !== "number") {
    return null
  }
  const scopes: GrantScope[] = []
  for (const scope of o.scopes) {
    if ((scope === "peer" || scope === "window") && !scopes.includes(scope)) {
      scopes.push(scope)
    }
  }
  if (scopes.length === 0) {
    return null
  }
  return { v: 1, scopes, detectedAtMs: o.detectedAtMs }
}

export async function loadGrantAlert(): Promise<GrantAlert | null> {
  const area = sessionArea()
  if (area === null) {
    return null
  }
  const stored = await area.get(SECURITY_GRANT_ALERT_KEY)
  return parseAlert(stored[SECURITY_GRANT_ALERT_KEY])
}

export async function reportGrantMismatch(scope: GrantScope): Promise<void> {
  console.warn(`[bmxt security] ${scope} grants failed the integrity check; treating them as none`)
  const area = sessionArea()
  if (area === null) {
    return
  }
  const previous = await loadGrantAlert()
  if (previous !== null && previous.scopes.includes(scope)) {
    return
  }
  const scopes: GrantScope[] = previous === null ? [scope] : [...previous.scopes, scope]
  const alert: GrantAlert = { v: 1, scopes, detectedAtMs: Date.now() }
  await area.set({ [SECURITY_GRANT_ALERT_KEY]: alert })
}

export async function clearGrantAlert(): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  await area.remove(SECURITY_GRANT_ALERT_KEY)
}

export function subscribeGrantAlert(listener: () => void): () => void {
  if (typeof chrome === "undefined" || chrome.storage?.onChanged === undefined) {
    return () => {}
  }
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName === "session" && SECURITY_GRANT_ALERT_KEY in changes) {
      listener()
    }
  }
  chrome.storage.onChanged.addListener(handler)
  return () => {
    chrome.storage.onChanged.removeListener(handler)
  }
}
