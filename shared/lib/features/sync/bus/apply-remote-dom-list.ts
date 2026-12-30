/**
 * EN: Handle peer `dom_list` — capture DOM lines for a tab (document or viewport).
 *     Optional `--scroll-scan` observes lazy-load via scroll + fingerprint stability.
 *     `--paths` (default on remote) appends the dotted path to each data row.
 * JA: peer `dom_list` — タブの DOM 行を取得。任意の `--scroll-scan` はスクロール＋
 *     fingerprint 安定で遅延ロードを観測する。`--paths`（遠隔では既定）は各データ行に
 *     path を付ける。wire 向け分割は command bus 側。
 */

import { captureDomListForTab } from "../../dom/dom-list-capture.ts"
import type { DomListCapture } from "../../dom/dom-list-capture.ts"
import { captureDomViewportForTab } from "../../dom/dom-viewport-capture.ts"
import type { DomListFlavor } from "../../dom/dom-picker-mode.ts"
import {
  formatDomScrollScanMetaLine,
  runDomScrollScanLoop,
  sanitizeDomScrollScanOptions,
  type DomScrollScanOptions
} from "../../dom/dom-scroll-scan.ts"
import { DEFAULT_UI_LOCALE, type UiLocale } from "../../setting/locale.ts"
import { tDomList } from "../../setting/i18n/ns/dom-list.ts"

const MAX_DOM_LIST_LINES = 4_000

export type RemoteDomListRequest = {
  tabId: number
  scope: string
  flavor: string
  showTag: boolean
  pattern: string
  scrollScan?: boolean
  scrollStepVh?: number | null
  scrollMax?: number | null
  scrollStable?: number | null
  paths?: boolean
  locale?: UiLocale
}

function normalizeFlavor(raw: string): DomListFlavor {
  return raw.trim() === "--react" ? "--react" : "--html"
}

function formatCaptureLines(capture: DomListCapture, showPaths: boolean): string[] {
  if (!showPaths) {
    return capture.lines
  }
  return capture.lines.map((line, index) => {
    if (index < capture.headerLineCount) {
      return line
    }
    const path = capture.jumpPaths[index]
    if (path === undefined || path === null || path.length === 0) {
      return line
    }
    return `${line}  ${path.join(".")}`
  })
}

async function captureOnce(
  tab: chrome.tabs.Tab,
  flavor: DomListFlavor,
  scope: "document" | "viewport",
  pattern: string,
  showTag: boolean,
  showPaths: boolean,
  locale: UiLocale
): Promise<string[]> {
  if (scope === "viewport") {
    const capture = await captureDomViewportForTab(tab, flavor, pattern, locale, showTag)
    return formatCaptureLines(capture, showPaths)
  }
  const capture = await captureDomListForTab(tab, flavor, pattern, locale, "normal", showTag)
  return formatCaptureLines(capture, showPaths)
}

function prependScanMeta(lines: string[], metaLine: string): string[] {
  if (lines.length === 0) {
    return [metaLine]
  }
  // EN: Insert after the first header line so title/url stay readable.
  // JA: 先頭ヘッダの直後に入れ、title/url の可読性を保つ。
  const out = [...lines]
  out.splice(1, 0, metaLine)
  return out
}

function withTruncationNotice(
  lines: string[],
  detail: string | null,
  locale: UiLocale
): { lines: string[]; detail: string | null } {
  if (lines.length <= MAX_DOM_LIST_LINES) {
    return { lines, detail }
  }
  const trunc = tDomList("domList.truncated", locale, {
    max: String(MAX_DOM_LIST_LINES)
  })
  const nextDetail = detail !== null ? `${detail};${trunc}` : trunc
  return { lines: [...lines.slice(0, MAX_DOM_LIST_LINES), trunc], detail: nextDetail }
}

export async function applyRemoteDomList(req: RemoteDomListRequest): Promise<{
  ok: boolean
  detail: string | null
  lines: string[]
}> {
  if (!Number.isFinite(req.tabId) || req.tabId < 0) {
    return { ok: false, detail: "invalid tabId", lines: [] }
  }
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(req.tabId)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: `tab not found: ${message}`, lines: [] }
  }

  const flavor = normalizeFlavor(req.flavor)
  const scope = req.scope.trim().toLowerCase() === "viewport" ? "viewport" : "document"
  const showPaths = req.paths === true
  const locale = req.locale ?? DEFAULT_UI_LOCALE
  const scanOpts: DomScrollScanOptions = sanitizeDomScrollScanOptions({
    enabled: req.scrollScan === true,
    stepVh: req.scrollStepVh,
    maxSteps: req.scrollMax,
    stableNeed: req.scrollStable
  })

  try {
    let lines: string[]
    let detail: string | null = null

    if (scanOpts.enabled) {
      const tabId = tab.id
      if (tabId === undefined) {
        return { ok: false, detail: "tab id missing", lines: [] }
      }
      const scanned = await runDomScrollScanLoop(tabId, scanOpts, () =>
        captureOnce(tab, flavor, scope, req.pattern, req.showTag, showPaths, locale)
      )
      lines = prependScanMeta(scanned.lines, formatDomScrollScanMetaLine(scanned.meta))
      detail = `scroll_scan=${scanned.meta.reason};steps=${scanned.meta.steps}`
    } else if (scope === "viewport") {
      // EN: Same rows as extension `dom -list --with` (header includes that label).
      // JA: 拡張の `dom -list --with` と同じ行（ヘッダにその表示名が入る）。
      lines = await captureOnce(tab, flavor, scope, req.pattern, req.showTag, showPaths, locale)
    } else {
      // EN: Full-page tree like extension `dom -list --normal` (not flat --with store).
      // JA: 拡張の `dom -list --normal` と同じツリー（--with 用 flat ではない）。
      lines = await captureOnce(tab, flavor, scope, req.pattern, req.showTag, showPaths, locale)
    }

    const truncated = withTruncationNotice(lines, detail, locale)
    return { ok: true, detail: truncated.detail, lines: truncated.lines }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: message, lines: [] }
  }
}
