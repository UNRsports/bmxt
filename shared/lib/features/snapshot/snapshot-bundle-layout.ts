import {
  SNAPSHOT_CACHE_DIR,
  SNAPSHOT_CACHE_PREFIX,
  SNAPSHOT_DIR,
  SNAPSHOT_ID_PREFIX,
  SNAPSHOT_INDEX_FILE,
  SNAPSHOT_STORE_VERSION
} from "./snapshot-spec.gen.ts"

/** EN: Subdirectory under the external settings bundle for Markdown snapshots. */
export const SNAPSHOTS_BUNDLE_DIR = SNAPSHOT_DIR

export const SNAPSHOTS_CACHE_DIR = SNAPSHOT_CACHE_DIR

export const SNAPSHOTS_INDEX_JSON_NAME = SNAPSHOT_INDEX_FILE

export function snapshotCacheRelPath(fileName: string): string {
  return `${SNAPSHOTS_BUNDLE_DIR}/${SNAPSHOTS_CACHE_DIR}/${fileName}`
}

export function isSnapshotCacheRelPath(path: string): boolean {
  return path.startsWith(`${SNAPSHOTS_BUNDLE_DIR}/${SNAPSHOTS_CACHE_DIR}/`)
}

/** EN: Search, reload, and index list only top-level snapshot Markdown. Cache files stay out. */
export function isListedSnapshotFileName(fileName: string): boolean {
  if (fileName.length === 0) {
    return false
  }
  if (fileName.includes("/") || fileName.includes("\\")) {
    return false
  }
  if (fileName === SNAPSHOTS_INDEX_JSON_NAME) {
    return false
  }
  if (fileName.startsWith(SNAPSHOT_CACHE_PREFIX)) {
    return false
  }
  return fileName.endsWith(".md")
}

export function isListedSnapshotRelPath(relPath: string): boolean {
  const prefix = `${SNAPSHOTS_BUNDLE_DIR}/`
  if (!relPath.startsWith(prefix)) {
    return false
  }
  return isListedSnapshotFileName(relPath.slice(prefix.length))
}

/** EN: Stable `index.json` id derived from the file name. */
export function snapshotIdForFileName(fileName: string): string {
  return `${SNAPSHOT_ID_PREFIX}${fileName}`
}

/** EN: True when a stored object declares a store version this build does not know. */
export function hasUnknownSnapshotStoreVersion(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") {
    return false
  }
  if (!("version" in raw)) {
    return false
  }
  return (raw as { version: unknown }).version !== SNAPSHOT_STORE_VERSION
}

export function hasUnknownSnapshotIndexVersion(text: string | null): boolean {
  if (!text) {
    return false
  }
  try {
    return hasUnknownSnapshotStoreVersion(JSON.parse(text))
  } catch {
    return false
  }
}

export class UnknownSnapshotStoreVersionError extends Error {
  constructor(store: string) {
    super(`unknown snapshot store version: ${store}`)
    this.name = "UnknownSnapshotStoreVersionError"
  }
}
