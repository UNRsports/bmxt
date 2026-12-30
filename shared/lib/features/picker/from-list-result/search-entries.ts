import type { ListResult } from "../../command-line/list-output/types.ts"
import type { PickerEntry, PickerSource } from "../../side-picker/model/picker-entry.ts"
import {
  SEARCH_HIT_PAGE_MATCHES_FIELD,
  parseSearchPageMatchesField
} from "../../search/search-page-matches-list-field.ts"

const KNOWN_SOURCES: readonly PickerSource[] = [
  "tab",
  "history",
  "bookmark",
  "page",
  "snapshot"
]

function parseSourceToken(raw: string): PickerSource {
  const token = raw.trim().toLowerCase()
  for (const source of KNOWN_SOURCES) {
    if (source === token) {
      return source
    }
  }
  return "history"
}

function parsePositiveId(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw
  }
  return undefined
}

/**
 * EN: Build search picker entries from `search.hit` records.
 * JA: `search.hit` からピッカー行を復元（`pageMatchesJson` があれば本文ヒットも復元）。
 */
export function pickerEntriesFromSearchListResult(listResult: ListResult): {
  entries: PickerEntry[]
  pattern: string
  emptyResultLines: string[] | undefined
} {
  const entries: PickerEntry[] = []
  const emptyResultLines: string[] = []
  let pattern = ""

  for (const record of listResult.records) {
    if (record.kind !== "search.hit") {
      continue
    }
    const fields = record.fields
    const fieldPattern = fields.pattern
    if (typeof fieldPattern === "string" && fieldPattern.length > 0 && pattern.length === 0) {
      pattern = fieldPattern
    }

    const sourceRaw = String(fields.source ?? "")
    const snapshotPath =
      typeof fields.path === "string" && fields.path.trim().length > 0 ? fields.path.trim() : ""
    const isSnapshot = sourceRaw.split(",").some((part) => part.trim() === "snapshot")
    if (sourceRaw === "notice" || ((fields.url === "" || fields.url === null) && !(isSnapshot && snapshotPath))) {
      const label = record.display?.label ?? String(fields.title ?? "")
      if (label.trim().length > 0) {
        emptyResultLines.push(label)
      }
      continue
    }

    const sourceParts = sourceRaw
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
    const sources = sourceParts.map(parseSourceToken)
    const primary = sources[0] ?? "history"
    const tabId = parsePositiveId(fields.tabId)
    const windowId = parsePositiveId(fields.windowId)
    const pageMatches = parseSearchPageMatchesField(fields[SEARCH_HIT_PAGE_MATCHES_FIELD])

    const meta: Record<string, string> = {}
    if (typeof fields.path === "string" && fields.path.trim().length > 0) {
      meta.path = fields.path.trim()
    }
    if (fields.store === "internal" || fields.store === "bridge") {
      meta.store = fields.store
    }
    if (typeof fields.deviceName === "string" && fields.deviceName.trim().length > 0) {
      meta.deviceName = fields.deviceName.trim()
    }
    if (typeof fields.remoteTabId === "number" && Number.isFinite(fields.remoteTabId)) {
      meta.remoteTabId = String(fields.remoteTabId)
    }
    if (typeof fields.absolutePath === "string" && fields.absolutePath.trim().length > 0) {
      meta.absolutePath = fields.absolutePath.trim()
    }
    if (typeof fields.bookmarkId === "string" && fields.bookmarkId.trim().length > 0) {
      meta.bookmarkId = fields.bookmarkId.trim()
    }
    if (typeof fields.parentId === "string" && fields.parentId.trim().length > 0) {
      meta.parentId = fields.parentId.trim()
    }
    if (typeof fields.dateAdded === "number" && Number.isFinite(fields.dateAdded)) {
      meta.dateAdded = String(fields.dateAdded)
    }
    if (typeof fields.lastVisitTime === "number" && Number.isFinite(fields.lastVisitTime)) {
      meta.lastVisitTime = String(fields.lastVisitTime)
    }
    if (typeof fields.visitCount === "number" && Number.isFinite(fields.visitCount)) {
      meta.visitCount = String(fields.visitCount)
    }
    if (typeof fields.deviceId === "string" && fields.deviceId.trim().length > 0) {
      meta.deviceId = fields.deviceId.trim()
    }
    const entry: PickerEntry = {
      id: `search-${String(fields.index ?? entries.length + 1)}-${String(fields.url)}`,
      source: primary,
      sources: sources.length > 1 ? sources : undefined,
      title: String(fields.title ?? ""),
      url: String(fields.url ?? ""),
      tabId,
      windowId,
      pageMatches,
      meta: Object.keys(meta).length > 0 ? meta : undefined
    }
    entries.push(entry)
  }

  return {
    entries,
    pattern,
    // EN: Cap / lookback notices also apply when there are openable hits.
    // JA: 件数・遡及の notice はヒットがある場合も返す。
    emptyResultLines: emptyResultLines.length > 0 ? emptyResultLines : undefined
  }
}
