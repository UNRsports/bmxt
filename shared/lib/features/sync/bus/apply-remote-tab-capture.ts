/**
 * EN: Handle peer `tab_capture` — DOM schematic JPEG + path inventory.
 * JA: peer `tab_capture` — DOM 模式図 JPEG と path inventory を返す。
 */

import {
  clampTabShotQuality,
  renderDomViewMapJpeg,
  serializeTabShotInventory
} from "../../tabs/dom-view-map.ts"

export type RemoteTabCaptureRequest = {
  tabId: number
  quality: number
}

export async function applyRemoteTabCapture(req: RemoteTabCaptureRequest): Promise<{
  ok: boolean
  detail: string | null
  mime: string
  data: string
  inventory: string
}> {
  if (!Number.isFinite(req.tabId) || req.tabId < 0) {
    return { ok: false, detail: "invalid tabId", mime: "", data: "", inventory: "" }
  }
  const quality = clampTabShotQuality(req.quality)
  const result = await renderDomViewMapJpeg(Math.trunc(req.tabId), quality)
  if (result.ok === false) {
    return { ok: false, detail: result.detail, mime: "", data: "", inventory: "" }
  }
  return {
    ok: true,
    detail: null,
    mime: result.mime,
    data: result.data,
    inventory: serializeTabShotInventory(result.targets)
  }
}
