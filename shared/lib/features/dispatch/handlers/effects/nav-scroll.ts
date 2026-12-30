/**
 * EN: Apply `nav_scroll` — move a page scroll region locally or on a Family peer.
 * JA: `nav_scroll` を適用する。ローカルまたは Family ピアのスクロール領域を動かす。
 */

import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { runPageScrollOnTab } from "../../../page-dom/run-dom-in-page.ts"
import { encodeScrollDetail } from "../../../page-dom/injected-page-scroll.ts"
import { getPeerCompat } from "../../../sync/compat/peer-compat-store.ts"
import { runRemoteNavControl } from "../../../tabs/run-remote-nav-control.ts"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "nav_scroll" }>

const NAV_SCROLL_FEATURE = "nav_scroll"

function formatScrollLine(
  ctx: DispatchHostContext,
  args: {
    tabId: string
    device: string
    direction: string
    position: number
    max: number
    atEdge: boolean
    target: string
  }
): string {
  if (args.device.length > 0) {
    return effectT(ctx, "effect.navScroll.remoteDone", {
      device: args.device,
      tabId: args.tabId,
      direction: args.direction,
      position: String(args.position),
      max: String(args.max),
      edge: args.atEdge ? "yes" : "no",
      target: args.target
    })
  }
  return effectT(ctx, "effect.navScroll.done", {
    tabId: args.tabId,
    direction: args.direction,
    position: String(args.position),
    max: String(args.max),
    edge: args.atEdge ? "yes" : "no",
    target: args.target
  })
}

function parseScrollDetail(detail: string | null): {
  position: number
  max: number
  atEdge: boolean
  target: string
} | null {
  if (detail === null || !detail.startsWith("scroll ")) {
    return null
  }
  const parts = detail.slice("scroll ".length).split(" ")
  const map = new Map<string, string>()
  for (const part of parts) {
    const eq = part.indexOf("=")
    if (eq <= 0) {
      continue
    }
    map.set(part.slice(0, eq), part.slice(eq + 1))
  }
  const position = Number(map.get("pos"))
  const max = Number(map.get("max"))
  if (!Number.isFinite(position) || !Number.isFinite(max)) {
    return null
  }
  return {
    position,
    max,
    atEdge: map.get("edge") === "1",
    target: map.get("target") ?? ""
  }
}

export { encodeScrollDetail }

export async function applyNavScrollEffect(ctx: DispatchHostContext, e: E): Promise<string[]> {
  const tabId = e.tab_id
  if (!Number.isInteger(tabId) || tabId < 0) {
    return [effectT(ctx, "effect.navPath.invalidTab", { tabId: String(tabId) })]
  }
  const direction = e.direction === "up" ? "up" : e.direction === "down" ? "down" : null
  if (direction === null) {
    return [effectT(ctx, "effect.navScroll.failed", { tabId: String(tabId), reason: "bad_direction" })]
  }
  const stepVh = Number.isInteger(e.step_vh) && e.step_vh >= 1 && e.step_vh <= 200 ? e.step_vh : 100
  const selector = e.selector.trim()
  const deviceId = e.device_id.trim()

  if (deviceId.length > 0) {
    const advert = getPeerCompat(deviceId)
    const features = advert?.features ?? null
    if (features !== null && !features.includes(NAV_SCROLL_FEATURE)) {
      return [effectT(ctx, "effect.navScroll.updatePeer", { device: deviceId })]
    }
    const remote = await runRemoteNavControl(deviceId, tabId, {
      kind: "scroll",
      direction,
      selector,
      stepVh
    })
    if (!remote.ok) {
      return [
        effectT(ctx, "effect.navScroll.remoteFailed", {
          device: deviceId,
          reason: remote.detail ?? "failed"
        })
      ]
    }
    const parsed = parseScrollDetail(remote.detail)
    if (parsed === null) {
      return [
        effectT(ctx, "effect.navScroll.remoteDoneBare", {
          device: deviceId,
          tabId: String(tabId),
          direction
        })
      ]
    }
    return [
      formatScrollLine(ctx, {
        tabId: String(tabId),
        device: deviceId,
        direction,
        position: parsed.position,
        max: parsed.max,
        atEdge: parsed.atEdge,
        target: parsed.target
      })
    ]
  }

  const local = await runPageScrollOnTab(tabId, direction, selector, stepVh)
  if (!local.ok) {
    return [
      effectT(ctx, "effect.navScroll.failed", {
        tabId: String(tabId),
        reason: local.reason ?? "failed"
      })
    ]
  }
  return [
    formatScrollLine(ctx, {
      tabId: String(tabId),
      device: "",
      direction,
      position: local.position,
      max: local.max,
      atEdge: local.atEdge,
      target: local.target
    })
  ]
}
