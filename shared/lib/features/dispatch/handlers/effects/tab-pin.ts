import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { resolveTabRefDisplay, tabRefEffectLine } from "./tab-ref-effect-line"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "tab_pin" }>

/**
 * EN: Rust emits `pinned` as "true" / "false"; anything else is rejected.
 * JA: Rust は `pinned` を "true" / "false" で渡す。それ以外は拒否する。
 */
function parsePinned(raw: string): boolean | null {
  const value = raw.trim()
  if (value === "true") {
    return true
  }
  if (value === "false") {
    return false
  }
  return null
}

export async function applyTabPinEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const pinned = parsePinned(e.pinned)
  if (pinned === null) {
    return [effectT(ctx, "effect.tabPin.badArgs")]
  }
  const doneKey = pinned ? "effect.tabPin.pinned" : "effect.tabPin.unpinned"
  const ids = e.tab_ids.filter((id) => Number.isInteger(id) && id >= 0)
  const deviceId = e.device_id.trim()

  if (deviceId.length > 0) {
    if (ids.length === 0) {
      return [effectT(ctx, "effect.tabPin.noTarget")]
    }
    const result = await runRemoteTabsOp(deviceId, {
      kind: "pin",
      tabIds: ids,
      pinned
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.tabPin.remoteFailed", {
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, pinned ? "effect.tabPin.remotePinned" : "effect.tabPin.remoteUnpinned", {
        count: String(ids.length),
        device: deviceId
      })
    ]
  }

  if (ids.length === 0) {
    const tab = await ctx.resolveTabArg(undefined)
    if (!tab?.id) {
      return [effectT(ctx, "effect.tabPin.noTarget")]
    }
    const display = await resolveTabRefDisplay(tab)
    try {
      await chrome.tabs.update(tab.id, { pinned })
    } catch {
      return [tabRefEffectLine(ctx, "effect.tabPin.failed", display)]
    }
    return [tabRefEffectLine(ctx, doneKey, display)]
  }

  const lines: string[] = []
  for (const tabId of ids) {
    const display = await resolveTabRefDisplay(tabId)
    try {
      await chrome.tabs.update(tabId, { pinned })
      lines.push(tabRefEffectLine(ctx, doneKey, display))
    } catch {
      lines.push(tabRefEffectLine(ctx, "effect.tabPin.failed", display))
    }
  }
  return lines
}
