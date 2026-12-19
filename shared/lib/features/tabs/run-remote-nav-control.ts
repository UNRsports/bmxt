import { getSyncService } from "../sync/facade/sync-service.ts"
import type { SyncNavControlOutcome } from "../sync/bus/nav-control-detail.ts"
import type { SyncNavControlSendOptions } from "../sync/stabilizers/command-bus.ts"
import type { SyncNavControlOp } from "../sync/types.ts"

/**
 * EN: Forward a nav_control payload to a Family peer via the sync service.
 * JA: nav_control ペイロードを sync service 経由で Family ピアへ転送する。
 */
export async function runRemoteNavControl(
  deviceId: string,
  tabId: number,
  op: SyncNavControlOp,
  options?: SyncNavControlSendOptions
): Promise<SyncNavControlOutcome> {
  return getSyncService().navControl(deviceId, tabId, op, options)
}
