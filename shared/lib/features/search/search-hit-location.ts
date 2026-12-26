/**
 * EN: Human-readable absolute path, channel, and instance of a search hit.
 * JA: 検索ヒットの絶対パス · チャンネル · インスタンス。
 */

import type { PickerEntry } from "../side-picker/model/picker-entry.ts"
import type { UiLocale } from "../setting/locale.ts"
import { tSearch } from "../setting/i18n/ns/search.ts"
import { searchHitAbsolutePath, searchHitChannel } from "./search-hit-identity.ts"

function metaText(entry: PickerEntry, key: string): string {
  const value = entry.meta?.[key]
  return typeof value === "string" ? value.trim() : ""
}

function formatHitTime(raw: string): string {
  const ms = Number.parseFloat(raw)
  if (!Number.isFinite(ms) || ms <= 0) {
    return ""
  }
  const date = new Date(ms)
  if (!Number.isFinite(date.getTime())) {
    return ""
  }
  return date.toISOString().slice(0, 16).replace("T", " ")
}

/** EN: One location line for a search picker row or plain hit. */
export function searchHitLocationText(entry: PickerEntry, locale: UiLocale): string {
  const parts: string[] = [searchHitAbsolutePath(entry)]
  const channel = searchHitChannel(entry)

  if (channel === "snapshot") {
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
    if (entry.url.trim().length > 0) {
      parts.push(tSearch("search.hit.location.snapshotRef", locale, { url: entry.url.trim() }))
    }
    return parts.join(" · ")
  }

  if (channel === "page") {
    const tabId = entry.tabId != null ? String(entry.tabId) : metaText(entry, "remoteTabId")
    if (tabId.length > 0) {
      parts.push(tSearch("search.hit.location.page", locale, { tabId }))
    } else {
      parts.push(tSearch("search.hit.location.pageUnknownTab", locale))
    }
    return parts.join(" · ")
  }

  if (channel === "bookmark") {
    const added = formatHitTime(metaText(entry, "dateAdded"))
    const name = entry.title.trim()
    if (name.length > 0 && added.length > 0) {
      parts.push(tSearch("search.hit.location.bookmarkDetail", locale, { name, added }))
    } else {
      parts.push(tSearch("search.hit.location.bookmark", locale))
    }
    return parts.join(" · ")
  }

  if (channel === "history") {
    const visited = formatHitTime(metaText(entry, "lastVisitTime"))
    if (visited.length > 0) {
      parts.push(tSearch("search.hit.location.historyVisited", locale, { visited }))
    } else {
      parts.push(tSearch("search.hit.location.history", locale))
    }
    return parts.join(" · ")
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
