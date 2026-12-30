/**
 * EN: Common resource identity — factual absolute path, then channel, then instance key.
 * JA: 共通の資源同一性。事実の絶対パス、次にチャンネル、次にインスタンス鍵。
 *
 * `url` on a record is a reference used by URL actions (`open`, send). It is not the
 * identity of a snapshot file. Snapshot absolute paths use `snapshot://store/path`.
 */

export type ResourceChannel = "page" | "history" | "bookmark" | "snapshot"

const CHANNELS: readonly ResourceChannel[] = ["page", "history", "bookmark", "snapshot"]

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

export function isResourceChannel(value: string): value is ResourceChannel {
  return (CHANNELS as readonly string[]).includes(value)
}

/** EN: Absolute path for a web-channel row (page / history / bookmark). */
export function webChannelAbsolutePath(url: string): string {
  const trimmed = url.trim()
  if (trimmed.length === 0) {
    return ""
  }
  return webAbsolutePath(trimmed)
}

export function fileNameFromSnapshotPath(path: string): string {
  const trimmed = path.trim()
  if (trimmed.length === 0) {
    return ""
  }
  const slash = trimmed.lastIndexOf("/")
  if (slash < 0) {
    return trimmed
  }
  return trimmed.slice(slash + 1)
}
