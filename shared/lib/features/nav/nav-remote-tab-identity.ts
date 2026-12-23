/**
 * EN: Remote nav tab identity — tab ids are only unique within one browser session, so
 *     `nav -enter --device <id> --tab <n>` recalled from history may hit a different tab.
 *     We remember the last URL per (device, tab) and warn when it changed.
 *     Titles are shown as a human hint only; they never take part in drift detection.
 * JA: タブ ID はブラウザセッション内でのみ一意。履歴から呼び出した `--tab <n>` が別タブを指すことがあるため、
 *     (device, tab) ごとに前回の URL を覚え、変わっていれば警告する。タイトルは目印の表示のみで判定には使わない。
 */

import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
export const NAV_REMOTE_TAB_URL_MEMORY_MAX = 64
const URL_MAX_BYTES = 6144
const DEVICE_ID_MAX_BYTES = 128
const LOG_TITLE_MAX_BYTES = 600
const LOG_URL_MAX_BYTES = 1536

export type RemoteTabUrlEntry = {
  url: string
  at: number
}

/** EN: key = `${deviceId}\n${tabId}` → last seen URL. */
export type RemoteTabUrlMemory = Record<string, RemoteTabUrlEntry>

export function remoteTabMemoryKey(deviceId: string, tabId: number): string | null {
  const id = deviceId.trim()
  if (id.length === 0 || exceedsUtf8Bytes(id, DEVICE_ID_MAX_BYTES) || id.includes("\n")) {
    return null
  }
  if (!Number.isSafeInteger(tabId) || tabId < 0) {
    return null
  }
  return `${id}\n${tabId}`
}

function isValidUrlText(url: unknown): url is string {
  return typeof url === "string" && url.length > 0 && !exceedsUtf8Bytes(url, URL_MAX_BYTES)
}

/** EN: Validate stored memory; drop malformed entries instead of failing. */
export function normalizeRemoteTabUrlMemory(raw: unknown): RemoteTabUrlMemory {
  const out: RemoteTabUrlMemory = {}
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return out
  }
  const entries = Object.entries(raw as Record<string, unknown>)
  for (const [key, value] of entries) {
    if (!key.includes("\n") || exceedsUtf8Bytes(key, DEVICE_ID_MAX_BYTES + 24)) {
      continue
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      continue
    }
    const record = value as Record<string, unknown>
    if (!isValidUrlText(record.url)) {
      continue
    }
    if (typeof record.at !== "number" || !Number.isFinite(record.at)) {
      continue
    }
    out[key] = { url: record.url, at: record.at }
  }
  return trimRemoteTabUrlMemory(out)
}

function trimRemoteTabUrlMemory(memory: RemoteTabUrlMemory): RemoteTabUrlMemory {
  const keys = Object.keys(memory)
  if (keys.length <= NAV_REMOTE_TAB_URL_MEMORY_MAX) {
    return memory
  }
  const newestFirst = keys.sort((a, b) => memory[b]!.at - memory[a]!.at)
  const out: RemoteTabUrlMemory = {}
  for (const key of newestFirst.slice(0, NAV_REMOTE_TAB_URL_MEMORY_MAX)) {
    out[key] = memory[key]!
  }
  return out
}

/** EN: Returns a new memory with `key` → `url` (oldest entries evicted past the cap). */
export function rememberRemoteTabUrl(
  memory: RemoteTabUrlMemory,
  key: string,
  url: string,
  now: number
): RemoteTabUrlMemory {
  if (!isValidUrlText(url)) {
    return memory
  }
  return trimRemoteTabUrlMemory({ ...memory, [key]: { url, at: now } })
}

/**
 * EN: Comparable form — fragment (`#…`) is ignored because in-page anchors do not change
 *     which page the tab shows; origin, path, and query must match.
 */
export function comparableRemoteTabUrl(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ""
    return parsed.href
  } catch {
    const hashAt = url.indexOf("#")
    return hashAt >= 0 ? url.slice(0, hashAt) : url
  }
}

export function isRemoteTabUrlDrift(previousUrl: string, currentUrl: string): boolean {
  return comparableRemoteTabUrl(previousUrl) !== comparableRemoteTabUrl(currentUrl)
}

/**
 * EN: Peer-supplied text for a single log line: strip control / bidi-override characters
 *     (log spoofing) and clip length.
 */
export function sanitizeRemoteLogText(text: string, maxBytes: number): string {
  let out = ""
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    const isControl = code < 0x20 || (code >= 0x7f && code < 0xa0)
    const isBidiOverride =
      (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
    if (isControl || isBidiOverride) {
      out += " "
      continue
    }
    out += ch
  }
  const trimmed = out.trim()
  if (!exceedsUtf8Bytes(trimmed, maxBytes)) {
    return trimmed
  }
  return `${clipUtf8(trimmed, maxBytes)}…`
}

export function remoteTabLogTitle(title: string): string {
  return sanitizeRemoteLogText(title, LOG_TITLE_MAX_BYTES)
}

export function remoteTabLogUrl(url: string): string {
  return sanitizeRemoteLogText(url, LOG_URL_MAX_BYTES)
}

export type RemoteTabCheck =
  | { kind: "found"; title: string; url: string | null; previousUrl: string | null; drift: boolean }
  | { kind: "missing" }
  | { kind: "lookup_failed"; detail: string }

/** EN: Pure decision from a tab lookup + stored memory (no I/O). */
export function evaluateRemoteTabCheck(
  lookup:
    | { ok: true; tab: { title: string; url: string | null } | null }
    | { ok: false; detail: string },
  previous: RemoteTabUrlEntry | null
): RemoteTabCheck {
  if (lookup.ok === false) {
    return { kind: "lookup_failed", detail: lookup.detail }
  }
  if (lookup.tab === null) {
    return { kind: "missing" }
  }
  const url = lookup.tab.url
  const previousUrl = previous?.url ?? null
  const drift = url !== null && previousUrl !== null && isRemoteTabUrlDrift(previousUrl, url)
  return { kind: "found", title: lookup.tab.title, url, previousUrl, drift }
}
