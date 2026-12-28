import { parseSnapshotVersion } from "./snapshot-markdown.ts"
import {
  SNAPSHOT_CACHE_PREFIX,
  SNAPSHOT_CAPTURE_DEFAULT,
  SNAPSHOT_SPEC_VERSION,
  SNAPSHOT_WATCH_HOST_SLUG_MAX,
  SNAPSHOT_WATCH_PREFIX
} from "./snapshot-spec.gen.ts"
import { isSnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"

function hostSlugFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "")
    const slug = host.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    if (slug.length > 0) {
      return slug.slice(0, SNAPSHOT_WATCH_HOST_SLUG_MAX)
    }
  } catch {
    /* ignore */
  }
  return "page"
}

/** EN: FNV-1a 32-bit hex of the canonical watch URL. */
export function snapshotWatchUrlHash(url: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < url.length; i += 1) {
    hash ^= url.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

export function buildSnapshotWatchFileName(
  url: string,
  capture: string = SNAPSHOT_CAPTURE_DEFAULT
): string {
  const host = hostSlugFromUrl(url)
  const hash = snapshotWatchUrlHash(url)
  return `${SNAPSHOT_WATCH_PREFIX}v${SNAPSHOT_SPEC_VERSION}-${capture}-${host}-${hash}.md`
}

export type ParsedSnapshotWatchFileName = {
  specVersion: number
  capture: string
  hostSlug: string
  urlHash: string
}

const WATCH_FILE_RE = /^watch-v([0-9]+)-([a-z0-9]{1,16})-([a-z0-9-]+)-([0-9a-f]{8})\.md$/
const CACHE_FILE_RE = /^watchcache-v([0-9]+)-([a-z0-9]{1,16})-([0-9a-f]{8})-([0-9]{14,17})\.md$/

export function parseSnapshotWatchFileName(fileName: string): ParsedSnapshotWatchFileName | null {
  const match = WATCH_FILE_RE.exec(fileName)
  if (!match) {
    return null
  }
  const specVersion = parseSnapshotVersion(match[1]!)
  const hostSlug = match[3]!
  if (specVersion === null || hostSlug.length > SNAPSHOT_WATCH_HOST_SLUG_MAX) {
    return null
  }
  return { specVersion, capture: match[2]!, hostSlug, urlHash: match[4]! }
}

export function isSnapshotWatchFileName(fileName: string): boolean {
  return parseSnapshotWatchFileName(fileName) !== null
}

/** EN: A watch entry runs only when its capture is known and its file name matches this version. */
export function isActiveSnapshotWatchEntry(capture: string, fileName: string, url: string): boolean {
  if (!isSnapshotWatchCaptureMode(capture)) {
    return false
  }
  const parsed = parseSnapshotWatchFileName(fileName)
  if (parsed === null) {
    return false
  }
  return (
    parsed.specVersion === SNAPSHOT_SPEC_VERSION &&
    parsed.capture === capture &&
    parsed.urlHash === snapshotWatchUrlHash(url)
  )
}

export function buildSnapshotWatchCacheFileName(
  url: string,
  capturedAt: string,
  capture: string = SNAPSHOT_CAPTURE_DEFAULT
): string {
  const stamp = capturedAt.replace(/[^0-9]/g, "").slice(0, 17)
  const hash = snapshotWatchUrlHash(url)
  return `${SNAPSHOT_CACHE_PREFIX}v${SNAPSHOT_SPEC_VERSION}-${capture}-${hash}-${stamp}.md`
}

export function isSnapshotWatchCacheFileName(fileName: string): boolean {
  const match = CACHE_FILE_RE.exec(fileName)
  return match !== null && parseSnapshotVersion(match[1]!) !== null
}

/** EN: Cache files are reused only for the same spec version, capture, and URL. */
export function isCurrentSnapshotWatchCacheFileName(
  fileName: string,
  url: string,
  capture: string
): boolean {
  const match = CACHE_FILE_RE.exec(fileName)
  if (!match) {
    return false
  }
  return (
    parseSnapshotVersion(match[1]!) === SNAPSHOT_SPEC_VERSION &&
    match[2] === capture &&
    match[3] === snapshotWatchUrlHash(url)
  )
}
