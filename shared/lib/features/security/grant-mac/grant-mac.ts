/**
 * EN: Grant tamper notice (todo §36 V6 / §38.G). Rust verifies stored grants under the vault
 *     `grants` key and records a mismatch in the session alert slot; this file reads that alert
 *     for the prompt window and clears it when the user dismisses it.
 * JA: 許可の改ざん通知（todo §36 V6 / §38.G）。保存された許可の検証と不一致の記録は Rust。ここは
 *     プロンプト窓のためにその通知を読み、利用者が閉じたら消すだけ。
 */

import { SECURITY_GRANT_ALERT_KEY } from "../../extension-storage/keys.ts"
import { loadSecurityView } from "../host/security-ops.ts"
import type { GrantAlert } from "../host/security-view.ts"

export type { GrantAlert } from "../host/security-view.ts"

function sessionArea(): chrome.storage.StorageArea | null {
  if (typeof chrome === "undefined" || chrome.storage?.session === undefined) {
    return null
  }
  return chrome.storage.session
}

export async function loadGrantAlert(): Promise<GrantAlert | null> {
  const view = await loadSecurityView()
  return view.grantAlert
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
