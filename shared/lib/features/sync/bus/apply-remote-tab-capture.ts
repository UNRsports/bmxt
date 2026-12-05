/**
 * EN: Handle peer `tab_capture` — activate tab and captureVisibleTab JPEG.
 * JA: peer `tab_capture` — タブをアクティブにして可視領域 JPEG を取得する。
 */

import {
  captureVisibleTabJpeg,
  clampTabShotQuality
} from "../../tabs/capture-visible-tab.ts"

export type RemoteTabCaptureRequest = {
  tabId: number
  quality: number
}

export async function applyRemoteTabCapture(req: RemoteTabCaptureRequest): Promise<{
  ok: boolean
  detail: string | null
  mime: string
  data: string
}> {
  if (!Number.isFinite(req.tabId) || req.tabId < 0) {
    return { ok: false, detail: "invalid tabId", mime: "", data: "" }
  }
  const quality = clampTabShotQuality(req.quality)
  const result = await captureVisibleTabJpeg(Math.trunc(req.tabId), quality)
  if (result.ok === false) {
    return { ok: false, detail: result.detail, mime: "", data: "" }
  }
  return {
    ok: true,
    detail: null,
    mime: result.mime,
    data: result.data
  }
}
