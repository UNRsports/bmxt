import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "close_tab" }>

export async function applyCloseTabEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const tabId = e.tab_id
  if (!Number.isInteger(tabId) || tabId < 0) {
    return [effectT(ctx, "effect.closeTab.done", { tabId: String(tabId) })]
  }
  const deviceId = e.device_id.trim()
  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "close_tabs",
      tabIds: [tabId]
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.closeTab.remoteFailed", {
          tabId: String(tabId),
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.closeTab.remoteDone", {
        tabId: String(tabId),
        device: deviceId
      })
    ]
  }
  await chrome.tabs.remove(tabId)
  return [effectT(ctx, "effect.closeTab.done", { tabId: String(tabId) })]
}
