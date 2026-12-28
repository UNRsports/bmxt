/** EN: Subdirectory under the external settings bundle for Markdown snapshots. */
export const SNAPSHOTS_BUNDLE_DIR = "snapshots"

export const SNAPSHOTS_CACHE_DIR = "cache"

export const SNAPSHOTS_INDEX_JSON_NAME = "index.json"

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
  if (fileName.startsWith("watchcache-")) {
    return false
  }
  return fileName.endsWith(".md")
}
