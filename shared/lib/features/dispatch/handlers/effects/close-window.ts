import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "close_window" }>

export async function applyCloseWindowEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const ids = e.window_ids.filter((id) => Number.isInteger(id) && id >= 0)
  if (ids.length === 0) {
    return [effectT(ctx, "effect.closeWindow.noTargets")]
  }
  const deviceId = e.device_id.trim()
  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "close_windows",
      windowIds: ids
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.closeWindow.remoteFailed", {
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.closeWindow.remoteDone", {
        device: deviceId,
        count: String(ids.length)
      })
    ]
  }
  const lines: string[] = []
  for (const windowId of ids) {
    try {
      await chrome.windows.remove(windowId)
      lines.push(effectT(ctx, "effect.closeWindow.done", { windowId: String(windowId) }))
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      lines.push(
        effectT(ctx, "effect.closeWindow.failed", {
          windowId: String(windowId),
          reason
        })
      )
    }
  }
  return lines
}
