/**
 * EN: Lazy-load observation for `dom -list --scroll-scan` — scroll by viewport
 *     fractions, re-capture, stop when capture fingerprint is stable (with caps).
 * JA: `dom -list --scroll-scan` の遅延ロード観測。ビューポート割合でスクロールし、
 *     再取得して fingerprint が安定したら停止（上限付き）。
 */

import { isScriptablePageUrl } from "../url/is-scriptable-page-url.ts"

export const DOM_SCROLL_SCAN_DEFAULT_STEP_VH = 100
export const DOM_SCROLL_SCAN_DEFAULT_MAX = 8
export const DOM_SCROLL_SCAN_DEFAULT_STABLE = 2
export const DOM_SCROLL_SCAN_SETTLE_MS = 300

export const DOM_SCROLL_SCAN_STEP_VH_MIN = 1
export const DOM_SCROLL_SCAN_STEP_VH_MAX = 200
export const DOM_SCROLL_SCAN_MAX_MIN = 1
export const DOM_SCROLL_SCAN_MAX_MAX = 32
export const DOM_SCROLL_SCAN_STABLE_MIN = 1
export const DOM_SCROLL_SCAN_STABLE_MAX = 5

export type DomScrollScanOptions = {
  enabled: boolean
  stepVh: number
  maxSteps: number
  stableNeed: number
}

export type DomScrollScanStopReason = "stable_diff" | "max_steps" | "scroll_failed"

export type DomScrollScanMeta = {
  steps: number
  stableStreak: number
  reason: DomScrollScanStopReason
  stepVh: number
  maxSteps: number
  stableNeed: number
}

export function sanitizeDomScrollScanOptions(raw: {
  enabled?: boolean
  stepVh?: number | null
  maxSteps?: number | null
  stableNeed?: number | null
}): DomScrollScanOptions {
  const enabled = raw.enabled === true
  let stepVh =
    typeof raw.stepVh === "number" && Number.isFinite(raw.stepVh)
      ? Math.trunc(raw.stepVh)
      : DOM_SCROLL_SCAN_DEFAULT_STEP_VH
  if (stepVh < DOM_SCROLL_SCAN_STEP_VH_MIN) {
    stepVh = DOM_SCROLL_SCAN_STEP_VH_MIN
  }
  if (stepVh > DOM_SCROLL_SCAN_STEP_VH_MAX) {
    stepVh = DOM_SCROLL_SCAN_STEP_VH_MAX
  }
  let maxSteps =
    typeof raw.maxSteps === "number" && Number.isFinite(raw.maxSteps)
      ? Math.trunc(raw.maxSteps)
      : DOM_SCROLL_SCAN_DEFAULT_MAX
  if (maxSteps < DOM_SCROLL_SCAN_MAX_MIN) {
    maxSteps = DOM_SCROLL_SCAN_MAX_MIN
  }
  if (maxSteps > DOM_SCROLL_SCAN_MAX_MAX) {
    maxSteps = DOM_SCROLL_SCAN_MAX_MAX
  }
  let stableNeed =
    typeof raw.stableNeed === "number" && Number.isFinite(raw.stableNeed)
      ? Math.trunc(raw.stableNeed)
      : DOM_SCROLL_SCAN_DEFAULT_STABLE
  if (stableNeed < DOM_SCROLL_SCAN_STABLE_MIN) {
    stableNeed = DOM_SCROLL_SCAN_STABLE_MIN
  }
  if (stableNeed > DOM_SCROLL_SCAN_STABLE_MAX) {
    stableNeed = DOM_SCROLL_SCAN_STABLE_MAX
  }
  return { enabled, stepVh, maxSteps, stableNeed }
}

/**
 * EN: Fingerprint of capture body (after first blank header line). Used as diff==0 stop.
 * JA: ヘッダ直後の本体 fingerprint。diff==0 停止に使う。
 */
export function fingerprintDomCaptureLines(lines: readonly string[]): string {
  let start = 0
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i] === "") {
      start = i + 1
      break
    }
  }
  const body = lines.slice(start)
  let hash = (body.length * 2654435761) | 0
  for (const line of body) {
    for (let i = 0; i < line.length; i += 1) {
      hash = (Math.imul(hash, 31) + line.charCodeAt(i)) | 0
    }
  }
  return `${body.length}:${(hash >>> 0).toString(16)}`
}

export function formatDomScrollScanMetaLine(meta: DomScrollScanMeta): string {
  return (
    `scroll-scan: steps=${meta.steps} stable=${meta.stableStreak}` +
    ` reason=${meta.reason} max=${meta.maxSteps} stepVh=${meta.stepVh}` +
    ` stableNeed=${meta.stableNeed}`
  )
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * EN: Scroll the tab by approximately `stepVh` percent of the viewport height.
 * JA: タブをビューポート高さの stepVh% 相当スクロールする。
 */
export async function scrollDomTabByViewportVh(
  tabId: number,
  stepVh: number
): Promise<boolean> {
  try {
    const tab = await chrome.tabs.get(tabId)
    if (!isScriptablePageUrl(tab.url)) {
      return false
    }
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (vh: number) => {
        const fraction = Number.isFinite(vh) ? vh / 100 : 1
        const deltaY = Math.max(1, Math.round(window.innerHeight * fraction))
        try {
          window.scrollBy({ top: deltaY, left: 0, behavior: "auto" })
        } catch {
          window.scrollBy(0, deltaY)
        }
        return { ok: true, deltaY }
      },
      args: [stepVh]
    })
    return Boolean((result as { ok?: boolean } | undefined)?.ok)
  } catch {
    return false
  }
}

export type DomScrollScanCaptureFn = () => Promise<string[]>

/**
 * EN: Scroll → settle → re-capture until fingerprint stable or caps hit.
 * JA: スクロール → settle → 再取得を、fingerprint 安定または上限まで繰り返す。
 */
export async function runDomScrollScanLoop(
  tabId: number,
  options: DomScrollScanOptions,
  capture: DomScrollScanCaptureFn
): Promise<{ lines: string[]; meta: DomScrollScanMeta }> {
  const initial = await capture()
  let previous = fingerprintDomCaptureLines(initial)
  let lines = initial
  let steps = 0
  let stableStreak = 0
  let reason: DomScrollScanStopReason = "max_steps"

  while (steps < options.maxSteps) {
    const scrolled = await scrollDomTabByViewportVh(tabId, options.stepVh)
    if (!scrolled) {
      reason = "scroll_failed"
      break
    }
    steps += 1
    await sleepMs(DOM_SCROLL_SCAN_SETTLE_MS)
    const nextLines = await capture()
    const nextFp = fingerprintDomCaptureLines(nextLines)
    lines = nextLines
    if (nextFp === previous) {
      stableStreak += 1
      if (stableStreak >= options.stableNeed) {
        reason = "stable_diff"
        break
      }
    } else {
      stableStreak = 0
      previous = nextFp
    }
  }

  if (steps >= options.maxSteps && reason !== "scroll_failed" && reason !== "stable_diff") {
    reason = "max_steps"
  }

  const meta: DomScrollScanMeta = {
    steps,
    stableStreak,
    reason,
    stepVh: options.stepVh,
    maxSteps: options.maxSteps,
    stableNeed: options.stableNeed
  }
  return { lines, meta }
}
