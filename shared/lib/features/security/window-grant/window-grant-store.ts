/**
 * EN: Time-limited "allow this browser" grants (session storage, todo §35/§36 V6). Creating,
 *     verifying, expiring and revoking them is Rust (`bmxt-gate`); this file reads the verified,
 *     still-active map for display and forwards a revoke click.
 * JA: 期限付きの「このブラウザを許可」（session storage、todo §35/§36 V6）。作成 · 検証 · 期限 ·
 *     取り消しは Rust（`bmxt-gate`）。ここは検証済みで有効な一覧を表示用に読み、取り消しの操作を渡すだけ。
 */

import { SECURITY_WINDOW_GRANTS_KEY } from "../../extension-storage/keys.ts"
import { loadSecurityView, revokeWindowGrantOp } from "../host/security-ops.ts"
import type { WindowGrantMap } from "../host/security-view.ts"

export type { WindowGrantMap } from "../host/security-view.ts"

/** EN: Verified, unexpired grants; `{}` while locked or when the stored MAC does not match. */
export async function loadWindowGrants(): Promise<WindowGrantMap> {
  const view = await loadSecurityView()
  return view.windowGrants
}

export async function revokeWindowGrant(deviceId: string): Promise<void> {
  await revokeWindowGrantOp(deviceId)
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
