import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { resolveTabRefDisplay, tabRefEffectLine } from "./tab-ref-effect-line"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "tab_reload" }>

export async function applyTabReloadEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const lines: string[] = []
  const ids = e.tab_ids.filter((id) => Number.isInteger(id) && id >= 0)
  const deviceId = e.device_id.trim()

  if (deviceId.length > 0) {
    if (ids.length === 0) {
      return [effectT(ctx, "effect.tabReload.noTarget")]
    }
    const result = await runRemoteTabsOp(deviceId, {
      kind: "reload",
      tabIds: ids
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.tabReload.remoteFailed", {
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.tabReload.remoteDone", {
        count: String(ids.length),
        device: deviceId
      })
    ]
  }

  if (ids.length === 0) {
    const tab = await ctx.resolveTabArg(undefined)
    if (!tab?.id) {
      return [effectT(ctx, "effect.tabReload.noTarget")]
    }
    const display = await resolveTabRefDisplay(tab)
    try {
      await chrome.tabs.reload(tab.id)
    } catch {
      return [tabRefEffectLine(ctx, "effect.tabReload.failed", display)]
    }
    return [tabRefEffectLine(ctx, "effect.tabReload.done", display)]
  }

  for (const tabId of ids) {
    const display = await resolveTabRefDisplay(tabId)
    try {
      await chrome.tabs.reload(tabId)
      lines.push(tabRefEffectLine(ctx, "effect.tabReload.done", display))
    } catch {
      lines.push(tabRefEffectLine(ctx, "effect.tabReload.failed", display))
    }
  }
  return lines
}
