import { securityGuidanceText } from "../security/index.ts"
import { getRunLocale } from "../setting/i18n/run-locale.ts"
import { getSyncService } from "../sync/facade/sync-service.ts"
import type { SyncTabsOp } from "../sync/types.ts"

/**
 * EN: Forward a tabs_ops payload to a Family peer via the sync service. §35 failure details
 *     (approval denied / expired, …) come back as guidance text for the caller's message.
 * JA: tabs_ops ペイロードを sync service 経由で Family ピアへ転送する。§35 の失敗 detail は
 *     案内文に置き換えて返す。
 */
export async function runRemoteTabsOp(
  deviceId: string,
  op: SyncTabsOp
): Promise<{ ok: boolean; detail: string | null }> {
  const result = await getSyncService().tabsOps(deviceId, op)
  if (result.ok) {
    return result
  }
  const guidance = securityGuidanceText(result.detail, deviceId, getRunLocale())
  if (guidance === null) {
    return result
  }
  return { ok: false, detail: guidance }
}
