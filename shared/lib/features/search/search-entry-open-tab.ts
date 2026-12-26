import type { PickerEntry } from "../side-picker/model/picker-entry"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url"

export type OpenTabResolution = { tabId: number; windowId: number }

/** EN: One `chrome.tabs.query` for many entries (avoids per-row queries). */
export async function listOpenTabsByNormalizedUrl(): Promise<Map<string, OpenTabResolution>> {
  const byUrl = new Map<string, OpenTabResolution>()
  const tabs = await chrome.tabs.query({})
  for (const tab of tabs) {
    if (tab.discarded || tab.id == null || tab.windowId == null || !isScriptablePageUrl(tab.url)) {
      continue
    }
    const key = tab.url ?? ""
    if (key.length > 0 && !byUrl.has(key)) {
      byUrl.set(key, { tabId: tab.id, windowId: tab.windowId })
    }
  }
  return byUrl
}

async function resolveStoredTabId(tabId: number): Promise<OpenTabResolution | null> {
  try {
    const tab = await chrome.tabs.get(tabId)
    if (
      !tab.discarded &&
      tab.id != null &&
      tab.windowId != null &&
      isScriptablePageUrl(tab.url)
    ) {
      return { tabId: tab.id, windowId: tab.windowId }
    }
  } catch {
    /* fall through */
  }
  return null
}

/**
 * EN: Resolve the open tab only for a page-channel hit, using its tabId.
 *     History, bookmark, and snapshot rows are not rewritten as open tabs by URL.
 * JA: page チャンネルのヒットだけ、その tabId で開タブを解決する。
 *     履歴・ブックマーク・snapshot を URL 一致で開タブ扱いしない。
 */
export async function resolveOpenTabForSearchEntry(
  entry: PickerEntry,
  _openTabsByUrl?: ReadonlyMap<string, OpenTabResolution>
): Promise<OpenTabResolution | null> {
  if (entry.source !== "page" || entry.tabId == null) {
    return null
  }
  return resolveStoredTabId(entry.tabId)
}

/** EN: True when this page-channel hit still refers to an open tab. */
export async function searchEntryHasOpenTab(entry: PickerEntry): Promise<boolean> {
  return (await resolveOpenTabForSearchEntry(entry)) !== null
}
