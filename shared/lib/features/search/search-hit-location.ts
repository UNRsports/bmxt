/**
 * EN: Human-readable place of a search hit (tab, snapshot store, history, bookmark).
 * JA: 検索ヒットの所在（タブ · snapshot の保存先 · 履歴 · ブックマーク）。
 */

import type { PickerEntry } from "../side-picker/model/picker-entry.ts"
import type { UiLocale } from "../setting/locale.ts"
import { tSearch } from "../setting/i18n/ns/search.ts"

function metaText(entry: PickerEntry, key: string): string {
  const value = entry.meta?.[key]
  return typeof value === "string" ? value.trim() : ""
}

/** EN: One location line for a search picker row or plain hit. */
export function searchHitLocationText(entry: PickerEntry, locale: UiLocale): string {
  const parts: string[] = []
  const sources = entry.sources && entry.sources.length > 0 ? entry.sources : [entry.source]

  if (sources.includes("snapshot") || entry.source === "snapshot") {
    const path = metaText(entry, "path")
    const store = metaText(entry, "store")
    const pathText = path.length > 0 ? path : tSearch("search.hit.location.noPath", locale)
    if (store === "bridge") {
      parts.push(tSearch("search.hit.location.snapshotBridge", locale, { path: pathText }))
    } else if (store === "internal") {
      parts.push(tSearch("search.hit.location.snapshotInternal", locale, { path: pathText }))
    } else {
      parts.push(tSearch("search.hit.location.snapshot", locale, { path: pathText }))
    }
    return parts.join(" · ")
  }

  if (sources.includes("page") || entry.source === "page") {
    const tabId = entry.tabId != null ? String(entry.tabId) : metaText(entry, "remoteTabId")
    if (tabId.length > 0) {
      parts.push(tSearch("search.hit.location.page", locale, { tabId }))
    } else {
      parts.push(tSearch("search.hit.location.pageUnknownTab", locale))
    }
  }
  if (sources.includes("bookmark") || entry.source === "bookmark") {
    parts.push(tSearch("search.hit.location.bookmark", locale))
  }
  if (sources.includes("history") || entry.source === "history") {
    parts.push(tSearch("search.hit.location.history", locale))
  }

  return parts.join(" · ")
}

/** EN: Device name plus location, for picker rows after `--peers`. */
export function searchHitWhereText(entry: PickerEntry, locale: UiLocale): string {
  const deviceName = metaText(entry, "deviceName")
  const location = searchHitLocationText(entry, locale)
  if (deviceName.length > 0 && location.length > 0) {
    return `${deviceName} · ${location}`
  }
  if (deviceName.length > 0) {
    return deviceName
  }
  return location
}
