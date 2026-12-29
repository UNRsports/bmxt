/**
 * EN: Forward a `dom_list` request to a Family peer via the sync service.
 * JA: `dom_list` 要求を sync service 経由で Family ピアへ転送する。
 */

import { getSyncService } from "../sync/facade/sync-service.ts"

export type RemoteDomListClientRequest = {
  tabId: number
  scope: string
  flavor: string
  showTag: boolean
  pattern: string
  scrollScan?: boolean
  scrollStepVh?: number | null
  scrollMax?: number | null
  scrollStable?: number | null
  paths?: boolean
}

export async function runRemoteDomList(
  deviceId: string,
  req: RemoteDomListClientRequest
): Promise<{ ok: boolean; detail: string | null; lines: string[] }> {
  return getSyncService().domList(deviceId, req)
}
