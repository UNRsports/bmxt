/**
 * EN: Forward a `tab_capture` request to a Family peer via the sync service.
 * JA: `tab_capture` 要求を sync service 経由で Family ピアへ転送する。
 */

import { getSyncService } from "../sync/facade/sync-service.ts"

export type RemoteTabCaptureClientRequest = {
  tabId: number
  quality: number
}

export async function runRemoteTabCapture(
  deviceId: string,
  req: RemoteTabCaptureClientRequest
): Promise<{
  ok: boolean
  detail: string | null
  mime: string
  data: string
  inventory: string
}> {
  return getSyncService().tabCapture(deviceId, req)
}
