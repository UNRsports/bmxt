/**
 * EN: Activate a tab then capture its window viewport as JPEG (extension API only).
 * JA: タブをアクティブにしてからウィンドウ可視領域を JPEG で取得（拡張 API のみ）。
 */

import { isScriptablePageUrl } from "../url/is-scriptable-page-url.ts"

/** EN: Default JPEG quality for `tab -shot` / peer `tab_capture`. */
export const TAB_SHOT_DEFAULT_QUALITY = 60

/** EN: Reject captures whose base64 payload exceeds this (wire / MCP budget). */
export const TAB_SHOT_MAX_BASE64_CHARS = 1_500_000

const JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,"

export type TabShotCaptureOk = {
  ok: true
  mime: "image/jpeg"
  /** EN: Raw base64 (no data-URL prefix). */
  data: string
  quality: number
  tabId: number
  byteLength: number
}

export type TabShotCaptureErr = {
  ok: false
  detail: string
}

export type TabShotCaptureResult = TabShotCaptureOk | TabShotCaptureErr

/**
 * EN: Clamp JPEG quality to 0..=100 (NaN / non-finite → default).
 * JA: JPEG quality を 0..=100 にクランプ（非数は既定値）。
 */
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

function parseJpegDataUrl(dataUrl: string): { data: string } | { detail: string } {
  const trimmed = dataUrl.trim()
  if (!trimmed.toLowerCase().startsWith(JPEG_DATA_URL_PREFIX)) {
    return { detail: "non_jpeg_capture" }
  }
  const data = trimmed.slice(JPEG_DATA_URL_PREFIX.length).replace(/\s+/g, "")
  if (data.length === 0) {
    return { detail: "empty_capture" }
  }
  if (data.length > TAB_SHOT_MAX_BASE64_CHARS) {
    return { detail: "capture_too_large" }
  }
  return { data }
}

/**
 * EN: Activate `tabId`, then `tabs.captureVisibleTab` as JPEG.
 * JA: `tabId` をアクティブにしてから可視領域を JPEG で撮る。
 */
export async function captureVisibleTabJpeg(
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

  const windowId = tab.windowId
  if (typeof windowId !== "number" || !Number.isFinite(windowId)) {
    return { ok: false, detail: "missing_window_id" }
  }

  try {
    await chrome.tabs.update(tabId, { active: true })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: `activate_failed:${reason}` }
  }

  // EN: Brief settle so the compositor shows the activated tab before capture.
  // JA: アクティブ反映後に撮るため短い待機を入れる。
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 50)
  })

  let dataUrl: string
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: "jpeg",
      quality
    })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: `capture_failed:${reason}` }
  }

  if (typeof dataUrl !== "string" || dataUrl.length === 0) {
    return { ok: false, detail: "empty_capture" }
  }

  const parsed = parseJpegDataUrl(dataUrl)
  if ("detail" in parsed) {
    return { ok: false, detail: parsed.detail }
  }

  return {
    ok: true,
    mime: "image/jpeg",
    data: parsed.data,
    quality,
    tabId,
    byteLength: parsed.data.length
  }
}

/**
 * EN: Format stdout meta + data lines for `tab -shot` (MCP parses `tab-shot-data:`).
 * JA: `tab -shot` の stdout meta / data 行（MCP が `tab-shot-data:` を解釈）。
 */
export function formatTabShotStdoutLines(args: {
  deviceId: string
  tabId: number
  quality: number
  mime: string
  data: string
}): string[] {
  const device = args.deviceId.trim().length > 0 ? args.deviceId.trim() : "local"
  const meta = [
    "tab-shot: ok",
    `mime=${args.mime}`,
    `quality=${args.quality}`,
    `bytes=${args.data.length}`,
    `device=${device}`,
    `tab=${args.tabId}`
  ].join(" ")
  return [meta, `tab-shot-data:${args.data}`]
}
