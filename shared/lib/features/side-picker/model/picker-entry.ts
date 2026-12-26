import { clipUtf8WithEllipsis } from "../../format/utf8-text.ts"
import {
  DEFAULT_SEARCH_LEGEND_MODE,
  formatSearchLegendLabel,
  type SearchLegendMode
} from "../../setting/search-legend-mode.ts"

export type PickerSource = "tab" | "history" | "bookmark" | "page" | "snapshot"

/** EN: One innerText line hit inside an open tab (`search -list --page`). */
export type SearchPageMatch = {
  lineNo: number
  snippet: string
  /** EN: Nth DOM occurrence of `snippet` on the tab (case-insensitive). */
  occurrence: number
  /** EN: Global 0-based needle index in page innerText at index time (scroll target). */
  globalOccurrence?: number
  /**
   * EN: A1 cell reference for Google Sheets CSV hits (open → `#gid=&range=`).
   * JA: Google スプレッドシート CSV ヒットの A1（開くとき `#gid=&range=`）。
   */
  cellRef?: string
  /** EN: Raw cell text for Sheets Find navigation when filters skew A1. */
  cellValue?: string
  /**
   * EN: False when A1 came from filtered gviz/htmlembed (row index may not match the sheet).
   * JA: フィルタ済み gviz 等由来の A1 は行番号がずれることがあるため false。
   */
  sheetsRowTrusted?: boolean
}
export type PickerEntry = {
  id: string
  source: PickerSource
  title: string
  url: string
  tabId?: number
  windowId?: number
  groupId?: number | null
  /** EN: Grouped line hits when `source === "page"` or `source === "snapshot"`. */
  pageMatches?: SearchPageMatch[]
  /** EN: Search hits merged by URL — which scopes matched (history / bookmark / page). */
  sources?: PickerSource[]
  meta?: Record<string, string>
}

const SEARCH_SOURCE_ORDER: PickerSource[] = ["history", "bookmark", "page", "snapshot"]

/** EN: Ordered scope labels for a merged search row. */
export function pickerEntrySearchSources(entry: PickerEntry): PickerSource[] {
  if (entry.sources && entry.sources.length > 0) {
    return SEARCH_SOURCE_ORDER.filter((s) => entry.sources!.includes(s))
  }
  if (SEARCH_SOURCE_ORDER.includes(entry.source)) {
    return [entry.source]
  }
  return []
}

/** EN: True when a search row should offer the in-picker open-target tree. */
export function searchEntryOffersOpenDestination(entry: PickerEntry): boolean {
  const sources = pickerEntrySearchSources(entry)
  return sources.includes("history") || sources.includes("bookmark")
}

/** EN: True when a snapshot row can offer `--open-url` / `--open-file`. */
export function searchEntryOffersSnapshotActions(entry: PickerEntry): boolean {
  if (entry.source !== "snapshot") {
    return false
  }
  const store = entry.meta?.store?.trim() ?? ""
  const path = entry.meta?.path?.trim() ?? ""
  return (store === "internal" || store === "bridge") && path.length > 0
}

/** EN: Picker row prefix for search results, e.g. `[history, page]` or `[⏱️ history]`. */
export function searchPickerSourceLabel(
  entry: PickerEntry,
  legendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE
): string {
  const sources = pickerEntrySearchSources(entry)
  if (sources.length === 0) {
    return formatSearchLegendLabel([entry.source], legendMode)
  }
  return formatSearchLegendLabel(sources, legendMode)
}

export function entryDisplayLine(
  entry: PickerEntry,
  legendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE
): string {
  return searchPickerSummaryLine(entry, legendMode)
}

/** EN: One picker row per tab; hit count only (detail shown in headline while cycling n/N). */
export function searchPickerSummaryLine(
  entry: PickerEntry,
  legendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE
): string {
  const title = entry.title.trim() || "(no title)"
  const url = entry.url.trim()
  const label = searchPickerSourceLabel(entry, legendMode)
  const base =
    url && !url.startsWith("(no ")
      ? `${label} ${title} — ${url}`
      : `${label} ${title}`
  const n = entry.pageMatches?.length ?? 0
  if (n > 1) {
    return `${base} · ${n} hits · n/N cycle`
  }
  if (n === 1) {
    const m = entry.pageMatches![0]!
    const lineTag = m.lineNo > 0 ? `L${m.lineNo}: ` : ""
    const preview =
      clipUtf8WithEllipsis(m.snippet, 168)
    return `${base} · ${lineTag}${preview}`
  }
  return base
}

/** EN: Full detail for the active page hit (headline suffix). */
export function searchPickerMatchDetail(entry: PickerEntry, matchHi = 0): string {
  const m = entry.pageMatches?.[matchHi] ?? entry.pageMatches?.[0]
  if (!m) {
    return ""
  }
  const lineTag = m.lineNo > 0 ? `L${m.lineNo}: ` : ""
  return `${lineTag}${m.snippet}`
}

/** EN: Picker row text; `matchHi` selects which page hit snippet to show. */
export function searchPickerDisplayLine(
  entry: PickerEntry,
  matchHi = 0,
  legendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE
): string {
  const title = entry.title.trim() || "(no title)"
  const url = entry.url.trim()
  const label = searchPickerSourceLabel(entry, legendMode)
  const base =
    url && !url.startsWith("(no ")
      ? `${label} ${title} — ${url}`
      : `${label} ${title}`
  const matches = entry.pageMatches
  if (!matches || matches.length === 0) {
    return base
  }
  const n = matches.length
  const m = matches[Math.min(Math.max(0, matchHi), n - 1)]!
  const hitLabel = n > 1 ? ` · hit ${matchHi + 1}/${n}` : ""
  const lineTag = m.lineNo > 0 ? `L${m.lineNo}: ` : ""
  const preview =
    clipUtf8WithEllipsis(m.snippet, 216)
  return `${base}${hitLabel} · ${lineTag}${preview}`
}
