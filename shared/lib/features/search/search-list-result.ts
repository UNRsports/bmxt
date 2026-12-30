import type { ListRecord, ListResult } from "../command-line/list-output/types.ts"
import { LIST_OUTPUT_SCHEMA } from "../command-line/list-output/types.ts"
import {
  DEFAULT_SEARCH_LEGEND_MODE,
  type SearchLegendMode
} from "../setting/search-legend-mode.ts"
import type { PickerEntry } from "../side-picker/model/picker-entry.ts"
import {
  pickerEntrySearchSources,
  searchPickerSummaryLine
} from "../side-picker/model/picker-entry.ts"
import { organizeSearchHits, searchHitAbsolutePath } from "./search-hit-identity.ts"
import {
  SEARCH_HIT_PAGE_MATCHES_FIELD,
  serializeSearchPageMatchesField
} from "./search-page-matches-list-field.ts"

function noticeRecordsFromAdapterLines(
  adapterLines: readonly string[],
  pattern: string
): ListRecord[] {
  const records: ListRecord[] = []
  let index = 0
  for (const line of adapterLines) {
    if (line.trim().length === 0) {
      continue
    }
    index += 1
    records.push({
      kind: "search.hit",
      fields: {
        index,
        source: "notice",
        title: line,
        url: "",
        tabId: null,
        hitCount: 0,
        pattern
      },
      display: { label: line }
    })
  }
  return records
}

/** EN: Leading free-form notice lines before the first `[history]` / … scope block. */
export function leadingSearchAdapterNoticeLines(adapterLines: readonly string[]): string[] {
  const leadingNotices: string[] = []
  for (const line of adapterLines) {
    const trimmed = line.trim()
    if (trimmed.length === 0) {
      continue
    }
    if (/^\[(history|bookmark|page|snapshot)\]$/i.test(trimmed)) {
      break
    }
    leadingNotices.push(line)
  }
  return leadingNotices
}

export function buildSearchListResult(
  entries: readonly PickerEntry[],
  pattern: string,
  adapterLines: readonly string[] = [],
  legendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE
): ListResult {
  const leadingNotices = leadingSearchAdapterNoticeLines(adapterLines)

  if (entries.length === 0) {
    return {
      schema: LIST_OUTPUT_SCHEMA,
      command: "search",
      subcommand: "-list",
      records: noticeRecordsFromAdapterLines(
        leadingNotices.length > 0 ? leadingNotices : adapterLines,
        pattern
      )
    }
  }

  const noticeRecords = noticeRecordsFromAdapterLines(leadingNotices, pattern)
  const organized = organizeSearchHits(entries)
  const records: ListRecord[] = organized.map((entry, index) => {
    const sources = pickerEntrySearchSources(entry)
    const sourceLabel = sources.length > 0 ? sources.join(",") : entry.source
    const hitCount = entry.pageMatches?.length ?? 0
    const summary = searchPickerSummaryLine(entry, legendMode)
    const pageMatchesJson = serializeSearchPageMatchesField(entry.pageMatches)
    const displayIndex = noticeRecords.length + index + 1
    const absolutePath = searchHitAbsolutePath(entry)
    const fields: ListRecord["fields"] = {
      index: displayIndex,
      source: sourceLabel,
      channel: sourceLabel,
      absolutePath,
      title: entry.title,
      url: entry.url,
      tabId: entry.tabId ?? null,
      hitCount,
      pattern
    }
    if (entry.windowId !== undefined && Number.isFinite(entry.windowId)) {
      fields.windowId = entry.windowId
    }
    if (pageMatchesJson !== null) {
      fields[SEARCH_HIT_PAGE_MATCHES_FIELD] = pageMatchesJson
    }
    const meta = entry.meta
    if (meta) {
      if (typeof meta.path === "string" && meta.path.length > 0) {
        fields.path = meta.path
        const slash = meta.path.lastIndexOf("/")
        fields.fileName = slash >= 0 ? meta.path.slice(slash + 1) : meta.path
      }
      if (meta.store === "internal" || meta.store === "bridge") {
        fields.store = meta.store
      }
      if (typeof meta.deviceName === "string" && meta.deviceName.length > 0) {
        fields.deviceName = meta.deviceName
      }
      if (typeof meta.bookmarkId === "string" && meta.bookmarkId.length > 0) {
        fields.bookmarkId = meta.bookmarkId
      }
      if (typeof meta.parentId === "string" && meta.parentId.length > 0) {
        fields.parentId = meta.parentId
      }
      if (typeof meta.dateAdded === "string" && meta.dateAdded.length > 0) {
        const n = Number.parseInt(meta.dateAdded, 10)
        if (Number.isFinite(n)) {
          fields.dateAdded = n
        }
      }
      if (typeof meta.lastVisitTime === "string" && meta.lastVisitTime.length > 0) {
        const n = Number.parseFloat(meta.lastVisitTime)
        if (Number.isFinite(n)) {
          fields.lastVisitTime = n
        }
      }
      if (typeof meta.visitCount === "string" && meta.visitCount.length > 0) {
        const n = Number.parseInt(meta.visitCount, 10)
        if (Number.isFinite(n)) {
          fields.visitCount = n
        }
      }
    }
    return {
      kind: "search.hit",
      fields,
      display: {
        label: summary,
        detail: absolutePath
      },
      pipeLine: [
        "search.hit",
        `index=${displayIndex}`,
        `source=${sourceLabel}`,
        `title=${JSON.stringify(entry.title)}`,
        `url=${JSON.stringify(entry.url)}`,
        `tabId=${entry.tabId ?? ""}`,
        `hitCount=${hitCount}`,
        `pattern=${JSON.stringify(pattern)}`
      ].join("\t")
    }
  })

  return {
    schema: LIST_OUTPUT_SCHEMA,
    command: "search",
    subcommand: "-list",
    records: [...noticeRecords, ...records]
  }
}
