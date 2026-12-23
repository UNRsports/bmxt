/**
 * EN: DOM schematic view map for `tab -shot` (no captureVisibleTab).
 * JA: `tab -shot` 用 DOM 模式図（captureVisibleTab 不使用）。
 */

import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url.ts"
import {
  bmxtDomViewMapInjected,
  type DomViewMapTargetPayload
} from "../page-dom/injected-dom-view-map.ts"

/** EN: Default JPEG quality for canvas encode. */
export const TAB_SHOT_DEFAULT_QUALITY = 60

/** EN: Reject maps whose base64 payload exceeds this (wire / MCP budget). */
export const TAB_SHOT_MAX_BASE64_BYTES = 1_500_000

export type TabShotTarget = DomViewMapTargetPayload

export type TabShotCaptureOk = {
  ok: true
  mime: "image/jpeg"
  data: string
  quality: number
  tabId: number
  byteLength: number
  vw: number
  vh: number
  targets: TabShotTarget[]
}

export type TabShotCaptureErr = {
  ok: false
  detail: string
}

export type TabShotCaptureResult = TabShotCaptureOk | TabShotCaptureErr

export function clampTabShotQuality(raw: number): number {
  if (!Number.isFinite(raw)) {
    return TAB_SHOT_DEFAULT_QUALITY
  }
  const n = Math.trunc(raw)
  if (n < 0) {
    return 0
  }
  if (n > 100) {
    return 100
  }
  return n
}

function sanitizeTargetLine(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, " ").trim()
}

/**
 * EN: One inventory line for MCP / CLI (`tab-shot-target: …`).
 * JA: MCP / CLI 用の 1 行 inventory（`tab-shot-target: …`）。
 */
export function formatTabShotTargetLine(t: TabShotTarget): string {
  const label = clipUtf8(sanitizeTargetLine(t.label), 240)
  const href = clipUtf8(sanitizeTargetLine(t.href), 900)
  return [
    "tab-shot-target:",
    `i=${t.index}`,
    `path=${t.path}`,
    `kind=${t.kind}`,
    `href=${href.length > 0 ? href : "-"}`,
    `label=${label.length > 0 ? label : "-"}`,
    `box=${t.x},${t.y},${t.w},${t.h}`
  ].join(" ")
}

/**
 * EN: Activate tab, inject DOM view-map painter, return JPEG + targets.
 * JA: タブをアクティブにし DOM 模式図を注入描画、JPEG と targets を返す。
 */
export async function renderDomViewMapJpeg(
  tabId: number,
  qualityRaw: number
): Promise<TabShotCaptureResult> {
  if (!Number.isInteger(tabId) || tabId < 0) {
    return { ok: false, detail: "invalid_tab_id" }
  }
  const quality = clampTabShotQuality(qualityRaw)

  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(tabId)
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: `tab_get_failed:${reason}` }
  }

  if (!isScriptablePageUrl(tab.url)) {
    return { ok: false, detail: "non_scriptable_url" }
  }

  try {
    await chrome.tabs.update(tabId, { active: true })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: `activate_failed:${reason}` }
  }

  await new Promise<void>((resolve) => {
    setTimeout(resolve, 30)
  })

  let injected: ReturnType<typeof bmxtDomViewMapInjected>
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: bmxtDomViewMapInjected,
      args: [quality]
    })
    injected = (result ?? { ok: false, detail: "empty_inject_result" }) as ReturnType<
      typeof bmxtDomViewMapInjected
    >
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: `inject_failed:${reason}` }
  }

  if (!injected.ok) {
    return { ok: false, detail: injected.detail ?? "view_map_failed" }
  }

  const data = typeof injected.data === "string" ? injected.data.replace(/\s+/g, "") : ""
  if (data.length === 0) {
    return { ok: false, detail: "empty_capture" }
  }
  if (exceedsUtf8Bytes(data, TAB_SHOT_MAX_BASE64_BYTES)) {
    return { ok: false, detail: "capture_too_large" }
  }

  const targets = Array.isArray(injected.targets) ? injected.targets : []
  return {
    ok: true,
    mime: "image/jpeg",
    data,
    quality,
    tabId,
    byteLength: data.length,
    vw: typeof injected.vw === "number" ? injected.vw : 0,
    vh: typeof injected.vh === "number" ? injected.vh : 0,
    targets
  }
}

/**
 * EN: Format stdout for `tab -shot` (MCP parses data + target lines).
 * JA: `tab -shot` の stdout（MCP が data と target 行を解釈）。
 */
export function formatTabShotStdoutLines(args: {
  deviceId: string
  tabId: number
  quality: number
  mime: string
  data: string
  vw?: number
  vh?: number
  targets?: readonly TabShotTarget[]
}): string[] {
  const device = args.deviceId.trim().length > 0 ? args.deviceId.trim() : "local"
  const targets = args.targets ?? []
  const meta = [
    "tab-shot: ok",
    "source=dom-view-map",
    `mime=${args.mime}`,
    `quality=${args.quality}`,
    `bytes=${args.data.length}`,
    `device=${device}`,
    `tab=${args.tabId}`,
    `vw=${args.vw ?? 0}`,
    `vh=${args.vh ?? 0}`,
    `targets=${targets.length}`
  ].join(" ")
  const lines = [meta]
  for (const t of targets) {
    lines.push(formatTabShotTargetLine(t))
  }
  lines.push(`tab-shot-data:${args.data}`)
  return lines
}

/** EN: Parse inventory lines back from wire `inventory` blob. */
export function parseTabShotInventoryBlob(raw: string): TabShotTarget[] {
  const out: TabShotTarget[] = []
  const text = raw.trim()
  if (text.length === 0) {
    return out
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed.startsWith("tab-shot-target:")) {
      continue
    }
    const body = trimmed.slice("tab-shot-target:".length).trim()
    const parts = body.split(/\s+/)
    let index = 0
    let path = ""
    let kind = ""
    let href = ""
    let label = ""
    let x = 0
    let y = 0
    let w = 0
    let h = 0
    for (const part of parts) {
      const eq = part.indexOf("=")
      if (eq <= 0) {
        continue
      }
      const key = part.slice(0, eq)
      const val = part.slice(eq + 1)
      if (key === "i") {
        index = Number.parseInt(val, 10) || 0
      } else if (key === "path") {
        path = val
      } else if (key === "kind") {
        kind = val
      } else if (key === "href") {
        href = val === "-" ? "" : val
      } else if (key === "label") {
        label = val === "-" ? "" : val
      } else if (key === "box") {
        const nums = val.split(",").map((n) => Number.parseInt(n, 10) || 0)
        x = nums[0] ?? 0
        y = nums[1] ?? 0
        w = nums[2] ?? 0
        h = nums[3] ?? 0
      }
    }
    if (index > 0 && path.length > 0) {
      out.push({ index, path, kind, label, href, x, y, w, h })
    }
  }
  return out
}

export function serializeTabShotInventory(targets: readonly TabShotTarget[]): string {
  return targets.map(formatTabShotTargetLine).join("\n")
}
