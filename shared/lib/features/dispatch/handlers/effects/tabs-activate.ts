import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "tabs_activate" }>

export async function applyTabsActivateEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const tabId = e.tab_id
  if (!Number.isInteger(tabId) || tabId < 0) {
    return [effectT(ctx, "effect.tabsActivate.invalid", { tabId: String(tabId) })]
  }
  const deviceId = e.device_id.trim()
  const focusWindow = e.focus === "true"
  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "activate",
      tabId,
      // EN: Peer resolves window via tabs.get; -1 is a placeholder (CLI parity).
      windowId: -1,
      focusWindow
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.tabsActivate.remoteFailed", {
          tabId: String(tabId),
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.tabsActivate.remoteDone", {
        tabId: String(tabId),
        device: deviceId
      })
    ]
  }
  try {
    const tab = await chrome.tabs.get(tabId)
    await chrome.tabs.update(tabId, { active: true })
    if (focusWindow && typeof tab.windowId === "number") {
      await chrome.windows.update(tab.windowId, { focused: true })
    }
    return [effectT(ctx, "effect.tabsActivate.done", { tabId: String(tabId) })]
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return [effectT(ctx, "effect.tabsActivate.failed", { tabId: String(tabId), reason })]
  }
}
