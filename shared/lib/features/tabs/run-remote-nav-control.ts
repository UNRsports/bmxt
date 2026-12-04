import { getSyncService } from "../sync/facade/sync-service.ts"
import type { SyncNavControlOp } from "../sync/types.ts"

/**
 * EN: Forward a nav_control payload to a Family peer via the sync service.
 * JA: nav_control ペイロードを sync service 経由で Family ピアへ転送する。
 */
export async function runRemoteNavControl(
  deviceId: string,
  tabId: number,
  op: SyncNavControlOp
): Promise<{ ok: boolean; detail: string | null }> {
  return getSyncService().navControl(deviceId, tabId, op)
}
