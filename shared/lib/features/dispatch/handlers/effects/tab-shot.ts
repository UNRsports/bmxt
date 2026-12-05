/**
 * EN: Apply `tab_shot` — local or peer viewport JPEG capture.
 * JA: `tab_shot` 適用。ローカルまたは peer の可視領域 JPEG を取得する。
 */

import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import {
  captureVisibleTabJpeg,
  clampTabShotQuality,
  formatTabShotStdoutLines,
  TAB_SHOT_DEFAULT_QUALITY
} from "../../../tabs/capture-visible-tab.ts"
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
    return formatTabShotStdoutLines({
      deviceId,
      tabId,
      quality,
      mime: result.mime.length > 0 ? result.mime : "image/jpeg",
      data: result.data
    })
  }

  const local = await captureVisibleTabJpeg(tabId, quality)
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
    data: local.data
  })
}
