/**
 * EN: Apply `dom_list` — local plain list / scroll-scan, or peer inventory via WebRTC.
 * JA: `dom_list` 適用。ローカル一覧／scroll-scan、または WebRTC 経由の peer 取得。
 */

import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { runPlainListForCommandId } from "../../../command-line/list-commands"
import type { UiLocale } from "../../../setting/locale"
import { getRunLocale } from "../../../setting/i18n/run-locale"
import { applyRemoteDomList } from "../../../sync/bus/apply-remote-dom-list.ts"
import { runRemoteDomList } from "../../../tabs/run-remote-dom-list.ts"
import { resolveDomListTab } from "../../../dom/dom-list-fetch.ts"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "dom_list" }>

function normalizeFlavor(raw: string): string {
  return raw.trim() === "--react" ? "--react" : "--html"
}

function resolveScope(e: E, pickerMode: "normal" | "with"): "document" | "viewport" {
  const scopeRaw = e.scope.trim().toLowerCase()
  if (scopeRaw === "viewport") {
    return "viewport"
  }
  if (scopeRaw === "document") {
    return "document"
  }
  return pickerMode === "with" ? "viewport" : "document"
}

export async function applyDomListEffect(ctx: DispatchHostContext, e: E): Promise<string[]> {
  const locale: UiLocale = ctx.uiLocale ?? getRunLocale()
  const pickerMode = e.pickerMode === "with" ? "with" : "normal"
  const showTag = e.showTag === "true" && pickerMode === "with"
  const flavor = normalizeFlavor(e.flavor)
  const scrollScan = e.scroll_scan === "true"
  const deviceId = e.device_id.trim()
  const scope = resolveScope(e, pickerMode)

  if (deviceId.length > 0) {
    if (!Number.isInteger(e.tab_id) || e.tab_id < 0) {
      return [
        effectT(ctx, "effect.domList.needTab", {
          device: deviceId
        })
      ]
    }
    const result = await runRemoteDomList(deviceId, {
      tabId: e.tab_id,
      scope,
      flavor,
      showTag,
      pattern: e.pattern,
      scrollScan,
      scrollStepVh: e.scroll_step_vh,
      scrollMax: e.scroll_max,
      scrollStable: e.scroll_stable
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.domList.remoteFailed", {
          device: deviceId,
          tabId: String(e.tab_id),
          reason: result.detail ?? "failed"
        })
      ]
    }
    return result.lines
  }

  if (scrollScan) {
    let tab: chrome.tabs.Tab | undefined
    if (Number.isInteger(e.tab_id) && e.tab_id >= 0) {
      try {
        tab = await chrome.tabs.get(e.tab_id)
      } catch {
        tab = undefined
      }
    } else {
      tab = await resolveDomListTab(ctx)
    }
    const tabId = tab?.id
    if (tabId === undefined || !Number.isInteger(tabId) || tabId < 0) {
      return [effectT(ctx, "effect.domList.noLocalTab", {})]
    }
    const result = await applyRemoteDomList({
      tabId,
      scope,
      flavor,
      showTag,
      pattern: e.pattern,
      scrollScan: true,
      scrollStepVh: e.scroll_step_vh,
      scrollMax: e.scroll_max,
      scrollStable: e.scroll_stable
    })
    if (!result.ok) {
      return [
        effectT(ctx, "effect.domList.localFailed", {
          tabId: String(tabId),
          reason: result.detail ?? "failed"
        })
      ]
    }
    return result.lines
  }

  return runPlainListForCommandId(
    "dom",
    {
      flavor,
      pattern: e.pattern,
      pickerMode,
      showTag
    },
    { locale, dispatchCtx: ctx }
  )
}
