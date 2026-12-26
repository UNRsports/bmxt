import { snapshotWatchUrlHash } from "./snapshot-watch-filename.ts"

/** EN: Cache directory under the snapshot directory. Not a merged watch file. */
export const SNAPSHOT_WATCH_CACHE_DIR = "watch-cache"

export function snapshotWatchCacheUrlDir(url: string): string {
  return `${SNAPSHOT_WATCH_CACHE_DIR}/${snapshotWatchUrlHash(url)}`
}

export function buildSnapshotWatchFragmentRelPath(url: string, fileName: string): string {
  return `${snapshotWatchCacheUrlDir(url)}/${fileName}`
}

export function isSnapshotWatchCacheRelPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "")
  if (normalized.includes(`/${SNAPSHOT_WATCH_CACHE_DIR}/`)) {
    return true
  }
  if (normalized.startsWith(`${SNAPSHOT_WATCH_CACHE_DIR}/`)) {
    return true
  }
  if (normalized.startsWith(`snapshots/${SNAPSHOT_WATCH_CACHE_DIR}/`)) {
    return true
  }
  return false
}

export function isSnapshotWatchSearchExcludedPath(path: string, fileName: string): boolean {
  if (isSnapshotWatchCacheRelPath(path) || isSnapshotWatchCacheRelPath(fileName)) {
    return true
  }
  return /^watchfrag-[0-9a-f]{8}-[0-9]{14,17}\.md$/.test(fileName)
}
