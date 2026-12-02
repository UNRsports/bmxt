import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { parseDomPathToken } from "../../../nav/parse-dom-path.ts"
import { runDomNavPathOnTab } from "../../../page-dom/run-dom-in-page.ts"
import type { DomNavPathAction } from "../../../page-dom/dom-list-in-page-message.ts"
import { runRemoteNavControl } from "../../../tabs/run-remote-nav-control.ts"

export type NavPathEffectKind = "click" | "move" | "type"

export async function applyNavPathEffect(
  ctx: DispatchHostContext,
  kind: NavPathEffectKind,
  args: { tab_id: number; path: string; device_id: string; text?: string }
): Promise<string[]> {
  const tabId = args.tab_id
  if (!Number.isInteger(tabId) || tabId < 0) {
    return [effectT(ctx, "effect.navPath.invalidTab", { tabId: String(tabId) })]
  }
  const pathSegs = parseDomPathToken(args.path)
  if (pathSegs === null) {
    return [effectT(ctx, "effect.navPath.invalid", { path: args.path })]
  }
  const pathLabel = pathSegs.join(".")
  const deviceId = args.device_id.trim()
  const text = typeof args.text === "string" ? args.text : ""

  if (deviceId.length > 0) {
    const op =
      kind === "click"
        ? { kind: "click_path" as const, path: pathSegs }
        : kind === "move"
          ? { kind: "move_path" as const, path: pathSegs }
          : { kind: "type_path" as const, path: pathSegs, text }
    const result = await runRemoteNavControl(deviceId, tabId, op)
    if (!result.ok) {
      if (kind === "click") {
        return [
          effectT(ctx, "effect.navClick.remoteFailed", {
            device: deviceId,
            reason: result.detail ?? "failed"
          })
        ]
      }
      if (kind === "move") {
        return [
          effectT(ctx, "effect.navMove.remoteFailed", {
            device: deviceId,
            reason: result.detail ?? "failed"
          })
        ]
      }
      return [
        effectT(ctx, "effect.navType.remoteFailed", {
          device: deviceId,
          reason: result.detail ?? "failed"
        })
      ]
    }
    if (kind === "click") {
      return [
        effectT(ctx, "effect.navClick.remoteDone", {
          device: deviceId,
          path: pathLabel
        })
      ]
    }
    if (kind === "move") {
      return [
        effectT(ctx, "effect.navMove.remoteDone", {
          device: deviceId,
          path: pathLabel
        })
      ]
    }
    return [
      effectT(ctx, "effect.navType.remoteDone", {
        device: deviceId,
        path: pathLabel
      })
    ]
  }

  const action: DomNavPathAction = kind
  const local = await runDomNavPathOnTab(tabId, action, pathSegs, text)
  if (!local.ok) {
    if (kind === "click") {
      return [
        effectT(ctx, "effect.navClick.failed", {
          tabId: String(tabId),
          path: pathLabel,
          reason: local.reason ?? "failed"
        })
      ]
    }
    if (kind === "move") {
      return [
        effectT(ctx, "effect.navMove.failed", {
          tabId: String(tabId),
          path: pathLabel,
          reason: local.reason ?? "failed"
        })
      ]
    }
    return [
      effectT(ctx, "effect.navType.failed", {
        tabId: String(tabId),
        path: pathLabel,
        reason: local.reason ?? "failed"
      })
    ]
  }
  if (kind === "click") {
    return [
      effectT(ctx, "effect.navClick.done", {
        tabId: String(tabId),
        path: pathLabel
      })
    ]
  }
  if (kind === "move") {
    return [
      effectT(ctx, "effect.navMove.done", {
        tabId: String(tabId),
        path: pathLabel
      })
    ]
  }
  return [
    effectT(ctx, "effect.navType.done", {
      tabId: String(tabId),
      path: pathLabel
    })
  ]
}
