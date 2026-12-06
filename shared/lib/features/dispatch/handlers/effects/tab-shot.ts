/**
 * EN: Apply `tab_shot` — local or peer DOM view-map JPEG + path inventory.
 * JA: `tab_shot` 適用。ローカルまたは peer の DOM 模式図 JPEG と path inventory。
 */

import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import {
  clampTabShotQuality,
  formatTabShotStdoutLines,
  parseTabShotInventoryBlob,
  renderDomViewMapJpeg,
  TAB_SHOT_DEFAULT_QUALITY
} from "../../../tabs/dom-view-map.ts"
import { runRemoteTabCapture } from "../../../tabs/run-remote-tab-capture.ts"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "tab_shot" }>

export async function applyTabShotEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const tabId = e.tab_id
  if (!Number.isInteger(tabId) || tabId < 0) {
    return [effectT(ctx, "effect.tabShot.invalidTab", { tabId: String(tabId) })]
  }
  const quality = clampTabShotQuality(
    Number.isFinite(e.quality) ? e.quality : TAB_SHOT_DEFAULT_QUALITY
  )
  const deviceId = e.device_id.trim()

  if (deviceId.length > 0) {
    const result = await runRemoteTabCapture(deviceId, { tabId, quality })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.tabShot.remoteFailed", {
          tabId: String(tabId),
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    const targets = parseTabShotInventoryBlob(result.inventory)
    return formatTabShotStdoutLines({
      deviceId,
      tabId,
      quality,
      mime: result.mime.length > 0 ? result.mime : "image/jpeg",
      data: result.data,
      targets
    })
  }

  const local = await renderDomViewMapJpeg(tabId, quality)
  if (local.ok === false) {
    return [
      effectT(ctx, "effect.tabShot.localFailed", {
        tabId: String(tabId),
        reason: local.detail
      })
    ]
  }
  return formatTabShotStdoutLines({
    deviceId: "",
    tabId: local.tabId,
    quality: local.quality,
    mime: local.mime,
    data: local.data,
    vw: local.vw,
    vh: local.vh,
    targets: local.targets
  })
}
