import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "tabs_new_blank" }>

export async function applyTabsNewBlankEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const deviceId = e.device_id.trim()
  const focus = e.focus === "true"
  const windowId =
    Number.isInteger(e.window_id) && e.window_id >= 0 ? e.window_id : null

  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "create_tab",
      windowId,
      url: null,
      active: focus
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.tabsNewBlank.remoteFailed", {
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.tabsNewBlank.remoteDone", {
        device: deviceId
      })
    ]
  }

  try {
    const props: chrome.tabs.CreateProperties = { active: focus }
    if (windowId !== null) {
      props.windowId = windowId
    }
    const tab = await chrome.tabs.create(props)
    if (tab.id === undefined) {
      return [effectT(ctx, "effect.tabsNewBlank.failed", { reason: "no_id" })]
    }
    if (focus && typeof tab.windowId === "number") {
      await chrome.windows.update(tab.windowId, { focused: true })
    }
    return [
      effectT(ctx, "effect.tabsNewBlank.done", {
        tabId: String(tab.id),
        windowId: String(tab.windowId ?? windowId ?? "")
      })
    ]
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return [effectT(ctx, "effect.tabsNewBlank.failed", { reason })]
  }
}
