/**
 * EN: Search-hit identity: factual absolute path, then channel, then instance key.
 * JA: 検索ヒットの同一性。事実の絶対パス、次にチャンネル、次にインスタンス鍵。
 */

import type { PickerEntry, PickerSource } from "../side-picker/model/picker-entry.ts"

const CHANNEL_ORDER: readonly PickerSource[] = ["page", "history", "bookmark", "snapshot"]

function metaText(entry: PickerEntry, key: string): string {
  const value = entry.meta?.[key]
  return typeof value === "string" ? value.trim() : ""
}

/** EN: Canonical web absolute path. Keeps query; drops hash; lowercases the host. */
export function webAbsolutePath(url: string): string {
  try {
    const parsed = new URL(url.trim())
    parsed.hash = ""
    parsed.hostname = parsed.hostname.toLowerCase()
    return parsed.href
  } catch {
    return url.trim()
  }
}

/** EN: Snapshot absolute path. This is a file locus, not the origin https URL. */
export function snapshotAbsolutePath(store: string, path: string): string {
  const storePart = store === "internal" || store === "bridge" ? store : "unknown"
  const pathPart = path.trim().length > 0 ? path.trim() : "(no path)"
  return `snapshot://${storePart}/${pathPart}`
}

export function searchHitChannel(entry: PickerEntry): PickerSource {
  return entry.source
}

/** EN: Factual absolute path of the matched data. */
export function searchHitAbsolutePath(entry: PickerEntry): string {
  const stored = metaText(entry, "absolutePath")
  if (stored.length > 0) {
    return stored
  }
  if (searchHitChannel(entry) === "snapshot") {
    return snapshotAbsolutePath(metaText(entry, "store"), metaText(entry, "path"))
  }
  return webAbsolutePath(entry.url)
}

/** EN: Distinguishes rows that share absolute path and channel. */
export function searchHitInstanceKey(entry: PickerEntry): string {
  const channel = searchHitChannel(entry)
  if (channel === "page") {
    if (entry.tabId != null) {
      return `tab:${entry.tabId}`
    }
    const remoteTabId = metaText(entry, "remoteTabId")
    return remoteTabId.length > 0 ? `tab:${remoteTabId}` : "tab:"
  }
  if (channel === "bookmark") {
    const bookmarkId = metaText(entry, "bookmarkId")
    if (bookmarkId.length > 0) {
      return `bookmark:${bookmarkId}`
    }
    return `bookmark:${entry.title}:${metaText(entry, "dateAdded")}`
  }
  if (channel === "history") {
    const visited = metaText(entry, "lastVisitTime")
    return visited.length > 0 ? `history:${visited}` : "history:"
  }
  if (channel === "snapshot") {
    return `snapshot:${metaText(entry, "store")}:${metaText(entry, "path")}`
  }
  return `${channel}:${entry.id}`
}

export function searchHitIdentityKey(entry: PickerEntry): string {
  const device = metaText(entry, "deviceId") || metaText(entry, "deviceName")
  return [device, searchHitAbsolutePath(entry), searchHitChannel(entry), searchHitInstanceKey(entry)].join(
    "\u0001"
  )
}

function channelRank(channel: PickerSource): number {
  const index = CHANNEL_ORDER.indexOf(channel)
  return index >= 0 ? index : CHANNEL_ORDER.length
}

/** EN: Stamp absolutePath onto meta so later stages do not re-derive from the origin URL. */
export function stampSearchHitIdentity(entry: PickerEntry): PickerEntry {
  const absolutePath = searchHitAbsolutePath(entry)
  return {
    ...entry,
    sources: [searchHitChannel(entry)],
    meta: {
      ...(entry.meta ?? {}),
      absolutePath
    }
  }
}

export function compareSearchHits(a: PickerEntry, b: PickerEntry): number {
  const pathCmp = searchHitAbsolutePath(a).localeCompare(searchHitAbsolutePath(b))
  if (pathCmp !== 0) {
    return pathCmp
  }
  const channelCmp = channelRank(searchHitChannel(a)) - channelRank(searchHitChannel(b))
  if (channelCmp !== 0) {
    return channelCmp
  }
  return searchHitInstanceKey(a).localeCompare(searchHitInstanceKey(b))
}

/**
 * EN: Keep one row per identity. Same absolute path stays grouped; channels stay separate.
 * JA: 同一性ごとに 1 行。同じ絶対パスは並べ、チャンネルは分けたままにする。
 */
export function organizeSearchHits(entries: readonly PickerEntry[]): PickerEntry[] {
  const seen = new Set<string>()
  const stamped: PickerEntry[] = []
  for (const entry of entries) {
    const next = stampSearchHitIdentity(entry)
    const key = searchHitIdentityKey(next)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    stamped.push(next)
  }
  stamped.sort(compareSearchHits)
  return stamped
}
