import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"
import { isNonEmptyTabIds } from "../../../tabs/controller/non-empty-tab-ids.ts"

type E = Extract<HostEffect, { kind: "group_add" }>

export async function applyGroupAddEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const tabIds = e.tab_ids.filter((id) => Number.isFinite(id) && id >= 0)
  const groupId = e.group_id
  if (!isNonEmptyTabIds(tabIds)) {
    return [effectT(ctx, "effect.groupAdd.noTabs")]
  }
  if (!Number.isFinite(groupId) || groupId < 0) {
    return [effectT(ctx, "effect.groupAdd.invalidGroup", { groupId: String(groupId) })]
  }
  const deviceId = e.device_id.trim()
  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "group_add",
      groupId,
      tabIds
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.groupAdd.remoteFailed", {
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.groupAdd.remoteDone", {
        groupId: String(groupId),
        count: String(tabIds.length),
        device: deviceId
      })
    ]
  }
  try {
    const group = await chrome.tabGroups.get(groupId)
    const windowId = group.windowId
    if (windowId !== undefined) {
      await chrome.tabs.move(tabIds, { windowId, index: -1 })
    }
    await chrome.tabs.group({ groupId, tabIds })
    return [
      effectT(ctx, "effect.groupAdd.done", {
        groupId: String(groupId),
        count: String(tabIds.length)
      })
    ]
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return [effectT(ctx, "effect.groupAdd.error", { reason })]
  }
}
