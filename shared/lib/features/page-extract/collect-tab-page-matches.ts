/**
 * EN: Collect page needle matches inside the tab (executeScript), return compact rows only.
 * JA: タブ内で needle マッチを収集し、コンパクトな行だけ返す。
 */

import type { SearchPageMatch } from "../side-picker/model/picker-entry"
import { isGoogleSheetsUrl } from "../url/parse-google-sheets-url"
import { clampPageExtractMaxBytes } from "./page-extract-limits"
import {
  bmxtCollectPageNeedleMatchesInPage,
  type InPageNeedleMatchCollectResult
} from "./collect-page-needle-matches-in-page"
import { PAGE_EXTRACT_CHANNEL, type PageExtractRequest } from "./page-extract-message"
import { collectSheetsPageMatchesFromOpenTab } from "./sheets/collect-sheets-page-matches"

/** EN: Longer than plain text extract — GitHub innerText + line scan needs headroom. */
const TAB_MATCH_COLLECT_MS = 2800
/** EN: Smaller UTF-8 byte prefix retried after a timeout. */
const FALLBACK_MATCH_SCAN_BYTES = 240_000
/** EN: Local ceiling when caller omits maxMatches (mirrors search MAX_MATCHES_PER_TAB). */
const DEFAULT_MAX_MATCHES = 500
/** EN: Local default scan prefix in UTF-8 bytes when caller omits maxTextBytes. */
const DEFAULT_MAX_TEXT_BYTES = 360_000

type Timed<T> = { status: "ok"; value: T } | { status: "timeout" } | { status: "fail" }

export type CollectTabPageMatchesResult = {
  matches: SearchPageMatch[]
  bodyBytes: number
  truncated: boolean
  title: string
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<Timed<T>> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) {
        return
      }
      settled = true
      resolve({ status: "timeout" })
    }, ms)
    promise.then(
      (value) => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        resolve({ status: "ok", value })
      },
      () => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        resolve({ status: "fail" })
      }
    )
  })
}

function normalizeCollectResult(raw: unknown): CollectTabPageMatchesResult | null {
  if (raw === null || typeof raw !== "object") {
    return null
  }
  const o = raw as InPageNeedleMatchCollectResult
  if (typeof o.title !== "string" || !Array.isArray(o.matches)) {
    return null
  }
  const bodyBytes =
    typeof o.bodyBytes === "number" && Number.isFinite(o.bodyBytes)
      ? Math.max(0, Math.floor(o.bodyBytes))
      : 0
  const truncated = o.truncated === true
  const matches: SearchPageMatch[] = []
  for (const item of o.matches) {
    if (item === null || typeof item !== "object") {
      continue
    }
    const m = item as Record<string, unknown>
    if (typeof m.lineNo !== "number" || typeof m.snippet !== "string") {
      continue
    }
    const snippet = m.snippet.trim()
    if (!snippet) {
      continue
    }
    const match: SearchPageMatch = {
      lineNo: Math.floor(m.lineNo),
      snippet,
      occurrence:
        typeof m.occurrence === "number" && Number.isFinite(m.occurrence)
          ? Math.max(0, Math.floor(m.occurrence))
          : 0
    }
    if (
      typeof m.globalOccurrence === "number" &&
      Number.isFinite(m.globalOccurrence) &&
      m.globalOccurrence >= 0
    ) {
      match.globalOccurrence = Math.floor(m.globalOccurrence)
    }
    if (typeof m.cellRef === "string") {
      const cellRef = m.cellRef.trim().toUpperCase()
      if (/^[A-Z]{1,3}\d{1,7}$/.test(cellRef)) {
        match.cellRef = cellRef
      }
    }
    matches.push(match)
  }
  return { title: o.title, bodyBytes, truncated, matches }
}

async function collectViaExecuteScript(
  tabId: number,
  needle: string,
  maxMatches: number,
  maxTextBytes: number
): Promise<Timed<CollectTabPageMatchesResult | null>> {
  const timed = await withTimeout(
    chrome.scripting.executeScript({
      target: { tabId },
      func: bmxtCollectPageNeedleMatchesInPage,
      args: [needle, maxMatches, maxTextBytes]
    }),
    TAB_MATCH_COLLECT_MS
  )
  if (timed.status !== "ok") {
    return timed
  }
  const result = timed.value?.[0]?.result
  return { status: "ok", value: normalizeCollectResult(result) }
}

async function collectViaContentScript(
  tabId: number,
  needle: string,
  maxMatches: number,
  maxTextBytes: number
): Promise<Timed<CollectTabPageMatchesResult | null>> {
  const request: PageExtractRequest = {
    channel: PAGE_EXTRACT_CHANNEL,
    maxBytes: maxTextBytes,
    collectMatches: true,
    needle,
    maxMatches
  }
  const timed = await withTimeout(
    chrome.tabs.sendMessage(tabId, request) as Promise<unknown>,
    TAB_MATCH_COLLECT_MS
  )
  if (timed.status !== "ok") {
    return timed
  }
  return { status: "ok", value: normalizeCollectResult(timed.value) }
}

/**
 * EN: Prefer in-tab match collection so the SW never receives full page text.
 * JA: 拡張側に本文全文を運ばず、タブ内でマッチだけ集める。
 */
export async function collectPageMatchesFromOpenTab(
  tab: chrome.tabs.Tab,
  needle: string,
  options?: {
    maxMatches?: number
    maxTextBytes?: number
  }
): Promise<CollectTabPageMatchesResult | null> {
  const tabId = tab.id
  const trimmed = needle.trim()
  if (tabId === undefined || !trimmed) {
    return null
  }

  // EN: Sheets cells are canvas-drawn — use CSV export via in-tab XHR, not innerText.
  // JA: Sheets のセルは canvas 描画のため、innerText ではなくタブ内 XHR の CSV export を使う。
  if (isGoogleSheetsUrl(tab.url)) {
    const sheets = await collectSheetsPageMatchesFromOpenTab(tab, trimmed, options)
    if (sheets.kind !== "ok") {
      return null
    }
    return sheets.result
  }

  const maxMatches = Math.max(
    1,
    Math.min(options?.maxMatches ?? DEFAULT_MAX_MATCHES, DEFAULT_MAX_MATCHES)
  )
  const rawMax =
    options?.maxTextBytes !== undefined ? options.maxTextBytes : DEFAULT_MAX_TEXT_BYTES
  const maxTextBytes = clampPageExtractMaxBytes(rawMax === 0 ? 0 : rawMax)

  const viaScript = await collectViaExecuteScript(tabId, trimmed, maxMatches, maxTextBytes)
  if (viaScript.status === "ok" && viaScript.value !== null) {
    return viaScript.value
  }
  if (viaScript.status === "timeout" && maxTextBytes > FALLBACK_MATCH_SCAN_BYTES) {
    // EN: Retry a smaller prefix before giving up (GitHub-scale pages).
    // JA: GitHub 級では短い先頭で再試行してから諦める。
    const small = await collectViaExecuteScript(
      tabId,
      trimmed,
      maxMatches,
      FALLBACK_MATCH_SCAN_BYTES
    )
    if (small.status === "ok" && small.value !== null) {
      return { ...small.value, truncated: true }
    }
  }

  // EN: Fast scripting failure → CS fallback (not after timeout — avoid double hang).
  // JA: scripting の即失敗時のみ CS へ（タイムアウト後の二重待ちはしない）。
  if (viaScript.status === "fail") {
    const viaCs = await collectViaContentScript(tabId, trimmed, maxMatches, maxTextBytes)
    if (viaCs.status === "ok" && viaCs.value !== null) {
      return viaCs.value
    }
  }
  return null
}
