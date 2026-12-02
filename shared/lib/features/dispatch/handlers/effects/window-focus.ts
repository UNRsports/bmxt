import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "window_focus" }>

export async function applyWindowFocusEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const windowId = e.window_id
  if (!Number.isInteger(windowId) || windowId < 0) {
    return [effectT(ctx, "effect.windowFocus.invalid", { windowId: String(windowId) })]
  }
  const deviceId = e.device_id.trim()
  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "focus_window",
      windowId
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.windowFocus.remoteFailed", {
          windowId: String(windowId),
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.windowFocus.remoteDone", {
        windowId: String(windowId),
        device: deviceId
      })
    ]
  }
  try {
    await chrome.windows.update(windowId, { focused: true })
    return [effectT(ctx, "effect.windowFocus.done", { windowId: String(windowId) })]
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return [
      effectT(ctx, "effect.windowFocus.failed", {
        windowId: String(windowId),
        reason
      })
    ]
  }
}
