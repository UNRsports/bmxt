/**
 * EN: `tab -pull` — open a Family peer's tabs on this browser. The peer tabs are closed only when
 *     Rust passed `close: "true"` (the user typed `--close`), as a separate held `close_tabs`
 *     request naming only the tabs that opened here (BMXT-WIRE §9.1 D1–D4).
 * JA: `tab -pull` — Family peer のタブをこのブラウザに開く。peer 側を閉じるのは Rust が
 *     `close: "true"`（利用者が `--close` を入力）を渡したときだけで、ここで開けたタブだけを
 *     別の保留される `close_tabs` 要求で送る（BMXT-WIRE §9.1 D1〜D4）。
 */

import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { resolveNormalBrowserWindowId } from "../shared"
import { getSyncService } from "../../../sync/facade/sync-service.ts"
import { runRemoteTabsOp } from "../../../tabs/run-remote-tabs-op.ts"
import { pullSourcesFromPeerRows } from "../../../tabs/pull-sources.ts"
import { securityGuidanceText } from "../../../security/index.ts"
import { getRunLocale } from "../../../setting/i18n/run-locale.ts"

type E = Extract<HostEffect, { kind: "tabs_pull" }>

function parseFlag(raw: string): boolean | null {
  const value = raw.trim()
  if (value === "true") {
    return true
  }
  if (value === "false") {
    return false
  }
  return null
}

async function resolvePlacement(
  e: E
): Promise<{ windowId: number | undefined; index: number | undefined }> {
  if (e.before_tab_id >= 0) {
    try {
      const before = await chrome.tabs.get(e.before_tab_id)
      if (e.window_id < 0 || before.windowId === e.window_id) {
        return { windowId: before.windowId, index: before.index }
      }
    } catch {
      /* EN: Unknown before-tab → end of the window below. */
    }
  }
  if (e.window_id >= 0) {
    return { windowId: e.window_id, index: undefined }
  }
  return { windowId: await resolveNormalBrowserWindowId(), index: undefined }
}

async function placeInGroup(e: E, ungroup: boolean, created: number[]): Promise<boolean> {
  const [first, ...rest] = created
  if (first === undefined) {
    return true
  }
  const tabIds: [number, ...number[]] = [first, ...rest]
  try {
    if (e.group_id >= 0) {
      await chrome.tabs.group({ groupId: e.group_id, tabIds })
    } else if (ungroup) {
      await chrome.tabs.ungroup(tabIds)
    }
    return true
  } catch {
    return false
  }
}

export async function applyTabsPullEffect(ctx: DispatchHostContext, e: E): Promise<string[]> {
  const deviceId = e.device_id.trim()
  const tabIds = e.tab_ids.filter((id) => Number.isInteger(id) && id >= 0)
  const ungroup = parseFlag(e.ungroup)
  const close = parseFlag(e.close)
  if (deviceId.length === 0 || tabIds.length === 0 || ungroup === null || close === null) {
    return [effectT(ctx, "effect.tabsPull.badArgs")]
  }

  const listed = await getSyncService().listRemoteTabs(deviceId, true)
  if (!listed.ok) {
    const reason =
      securityGuidanceText(listed.detail, deviceId, getRunLocale()) ?? listed.detail ?? "failed"
    return [effectT(ctx, "effect.tabsPull.listFailed", { device: deviceId, reason })]
  }
  const { sources, skipped } = pullSourcesFromPeerRows(listed.rows, tabIds)

  const placement = await resolvePlacement(e)
  const created: number[] = []
  const openedPeerTabIds: number[] = []
  let failed = 0
  for (const source of sources) {
    const props: chrome.tabs.CreateProperties = { url: source.url, active: false }
    if (placement.windowId !== undefined) {
      props.windowId = placement.windowId
    }
    if (placement.index !== undefined) {
      props.index = placement.index + created.length
    }
    try {
      const tab = await chrome.tabs.create(props)
      if (tab.id === undefined) {
        failed += 1
        continue
      }
      created.push(tab.id)
      openedPeerTabIds.push(source.peerTabId)
    } catch {
      failed += 1
    }
  }

  const lines = [
    effectT(ctx, "effect.tabsPull.opened", {
      count: String(created.length),
      device: deviceId
    })
  ]
  if (skipped + failed > 0) {
    lines.push(effectT(ctx, "effect.tabsPull.skipped", { count: String(skipped + failed) }))
  }
  if (!(await placeInGroup(e, ungroup, created))) {
    lines.push(effectT(ctx, "effect.tabsPull.groupFailed"))
  }
  if (!close) {
    if (created.length > 0) {
      lines.push(effectT(ctx, "effect.tabsPull.keptSource"))
    }
    return lines
  }
  if (openedPeerTabIds.length === 0) {
    return lines
  }
  const closed = await runRemoteTabsOp(deviceId, {
    kind: "close_tabs",
    tabIds: openedPeerTabIds
  })
  if (!closed.ok) {
    lines.push(
      effectT(ctx, "effect.tabsPull.closeFailed", {
        device: deviceId,
        reason: closed.detail ?? "failed"
      })
    )
    return lines
  }
  lines.push(
    effectT(ctx, "effect.tabsPull.closed", {
      count: String(openedPeerTabIds.length),
      device: deviceId
    })
  )
  return lines
}
