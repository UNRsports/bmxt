/**
 * EN: Handle peer `nav_control` — drive nav overlay via nav-tab-bridge.
 *     Does not activate the tab or focus the browser window (CLI keeps TTY focus).
 * JA: peer `nav_control` — nav-tab-bridge で overlay を駆動。
 *     タブ activate / ウィンドウ focus はしない（CLI は端末フォーカスのまま）。
 */

import type { SyncNavControlOp } from "../types.ts"
import {
  applyNavTypingOnTab,
  clearNavTypingOnTab,
  clickNavOverlayOnTab,
  forwardNavKeyOnTab,
  jumpQueryNavOverlayOnTab,
  moveNavOverlayOnTab,
  startNavOverlayOnTab,
  stopNavOverlayOnTab
} from "../../nav/nav-tab-bridge.ts"
import { runDomNavPathOnTab } from "../../page-dom/run-dom-in-page.ts"

function sanitizePath(raw: readonly number[]): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 128) {
    return null
  }
  const out: number[] = []
  for (const seg of raw) {
    if (!Number.isInteger(seg)) {
      return null
    }
    out.push(seg)
  }
  return out
}

export async function applyRemoteNavControl(
  tabId: number,
  op: SyncNavControlOp
): Promise<{ ok: boolean; detail: string | null }> {
  if (!Number.isFinite(tabId) || tabId < 0) {
    return { ok: false, detail: "invalid tabId" }
  }
  try {
    let result: { ok: boolean; reason?: string }
    switch (op.kind) {
      case "start":
        result = await startNavOverlayOnTab(tabId, null, op.useCenter === true)
        break
      case "stop":
        await stopNavOverlayOnTab(tabId)
        return { ok: true, detail: null }
      case "move":
        result = await moveNavOverlayOnTab(tabId, op.dx, op.dy, op.freeMove === true)
        break
      case "click":
        result = await clickNavOverlayOnTab(tabId)
        break
      case "key":
        result = await forwardNavKeyOnTab(tabId, {
          key: op.key,
          code: op.code,
          ctrlKey: op.ctrlKey === true,
          shiftKey: op.shiftKey === true,
          altKey: op.altKey === true,
          metaKey: op.metaKey === true
        })
        break
      case "jump_query":
        result = await jumpQueryNavOverlayOnTab(tabId, op.query, [], 0, op.preview === true)
        break
      case "apply_typing":
        result = await applyNavTypingOnTab(tabId, op.text)
        break
      case "clear_typing":
        result = await clearNavTypingOnTab(tabId)
        break
      case "click_path":
      case "move_path":
      case "type_path": {
        const path = sanitizePath(op.path)
        if (path === null) {
          return { ok: false, detail: "bad_path" }
        }
        const action =
          op.kind === "click_path" ? "click" : op.kind === "move_path" ? "move" : "type"
        const text = op.kind === "type_path" ? op.text : ""
        const pathResult = await runDomNavPathOnTab(tabId, action, path, text)
        if (pathResult.ok) {
          return { ok: true, detail: null }
        }
        return { ok: false, detail: pathResult.reason ?? "path_action_failed" }
      }
      default: {
        const _exhaustive: never = op
        void _exhaustive
        return { ok: false, detail: "unknown nav op" }
      }
    }
    if (result.ok) {
      return { ok: true, detail: null }
    }
    return { ok: false, detail: result.reason ?? "nav_control failed" }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: message }
  }
}
