import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"

type E = Extract<HostEffect, { kind: "close_group" }>

export async function applyCloseGroupEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const groupId = e.group_id
  if (!Number.isInteger(groupId) || groupId < 0) {
    return [effectT(ctx, "effect.closeGroup.invalid", { groupId: String(groupId) })]
  }
  const deviceId = e.device_id.trim()
  if (deviceId.length > 0) {
    const result = await runRemoteTabsOp(deviceId, {
      kind: "close_group",
      groupId
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.closeGroup.remoteFailed", {
          groupId: String(groupId),
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.closeGroup.remoteDone", {
        groupId: String(groupId),
        device: deviceId
      })
    ]
  }
  try {
    const tabs = await chrome.tabs.query({ groupId })
    const ids = tabs.map((t) => t.id).filter((id): id is number => id !== undefined)
    if (ids.length === 0) {
      return [effectT(ctx, "effect.closeGroup.empty", { groupId: String(groupId) })]
    }
    await chrome.tabs.remove(ids)
    return [
      effectT(ctx, "effect.closeGroup.done", {
        groupId: String(groupId),
        count: String(ids.length)
      })
    ]
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return [
      effectT(ctx, "effect.closeGroup.failed", { groupId: String(groupId), reason })
    ]
  }
}
