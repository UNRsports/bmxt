import type { PickerEntry, SearchPageMatch } from "../side-picker/model/picker-entry"
import { collectPageMatchesFromOpenTab } from "../page-extract/collect-tab-page-matches"
import { MAX_ENRICH_OPEN_TAB_ENTRIES, MAX_MATCHES_PER_TAB, PAGE_SCAN_PREFIX_BYTES } from "./limits.ts"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url"

function assignSnippetOccurrences(matches: SearchPageMatch[]): SearchPageMatch[] {
  const counts = new Map<string, number>()
  return matches.map((m) => {
    const key = m.snippet.toLowerCase()
    const occurrence = counts.get(key) ?? 0
    counts.set(key, occurrence + 1)
    return { ...m, occurrence }
  })
}

function preferRicherMatches(
  current: SearchPageMatch[] | undefined,
  next: SearchPageMatch[]
): SearchPageMatch[] {
  const curBody = (current ?? []).filter((m) => m.lineNo > 0).length
  const nextBody = next.filter((m) => m.lineNo > 0).length
  if (nextBody > curBody) {
    return assignSnippetOccurrences(next)
  }
  if (nextBody === curBody && next.length > (current?.length ?? 0)) {
    return assignSnippetOccurrences(next)
  }
  return current ?? next
}

/**
 * EN: Refresh body hits on page-channel rows by tabId. Other channels keep their identity.
 * JA: page チャンネルの行だけ、tabId で本文ヒットを更新する。他チャンネルの同一性は変えない。
 */
export async function enrichSearchPickerEntriesFromOpenTabs(
  entries: PickerEntry[],
  pattern: string,
  maxPageTextBytes?: number
): Promise<PickerEntry[]> {
  const needle = pattern.trim()
  if (!needle || entries.length === 0) {
    return entries
  }

  const tabs = await chrome.tabs.query({})
  const tabById = new Map<number, chrome.tabs.Tab>()
  for (const tab of tabs) {
    if (tab.discarded || typeof tab.id !== "number" || !isScriptablePageUrl(tab.url)) {
      continue
    }
    tabById.set(tab.id, tab)
  }

  if (tabById.size === 0) {
    return entries
  }

  const readMaxBytes =
    maxPageTextBytes === 0
      ? 0
      : maxPageTextBytes !== undefined
        ? maxPageTextBytes
        : PAGE_SCAN_PREFIX_BYTES

  const out: PickerEntry[] = []
  let enrichedCount = 0
  for (const entry of entries) {
    if (entry.source !== "page" || entry.tabId == null) {
      out.push(entry)
      continue
    }
    const tab = tabById.get(entry.tabId)
    if (!tab || tab.id === undefined) {
      out.push(entry)
      continue
    }

    if (enrichedCount >= MAX_ENRICH_OPEN_TAB_ENTRIES) {
      out.push(entry)
      continue
    }

    const collected = await collectPageMatchesFromOpenTab(tab, needle, {
      maxMatches: MAX_MATCHES_PER_TAB,
      maxTextBytes: readMaxBytes
    })
    if (collected === null || collected.matches.length === 0) {
      out.push(entry)
      continue
    }

    const bodyMatches = collected.matches.filter((m) => m.lineNo > 0)
    if (bodyMatches.length === 0) {
      out.push(entry)
      continue
    }

    const windowId = typeof tab.windowId === "number" ? tab.windowId : entry.windowId
    enrichedCount += 1
    out.push({
      ...entry,
      source: "page",
      sources: ["page"],
      tabId: tab.id,
      windowId,
      pageMatches: preferRicherMatches(entry.pageMatches, collected.matches),
      id: `page-tab-${tab.id}`
    })
  }

  return out
}
