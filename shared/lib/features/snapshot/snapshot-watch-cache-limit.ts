import { utf8ByteLength } from "../format/utf8-text.ts"
import {
  SNAPSHOT_WATCH_CACHE_MAX_FILES,
  SNAPSHOT_WATCH_CACHE_MAX_TOTAL_BYTES
} from "./snapshot-spec.gen.ts"

export type SnapshotWatchCacheFile = {
  fileName: string
  capturedAt: string
  markdown: string
}

/** EN: Listing record of one cache file. The body is stored apart. */
export type SnapshotWatchCacheRecord = {
  url: string
  fileName: string
  capturedAt: string
  bytes: number
}

function keepNewest<T>(files: readonly T[], sizeOf: (file: T) => number, maxFiles: number, maxTotalBytes: number): T[] {
  const kept: T[] = []
  let totalBytes = 0
  for (let index = files.length - 1; index >= 0; index -= 1) {
    const file = files[index]!
    const bytes = sizeOf(file)
    if (kept.length >= maxFiles || totalBytes + bytes > maxTotalBytes) {
      break
    }
    kept.push(file)
    totalBytes += bytes
  }
  return kept.reverse()
}

/** EN: Keep the newest cache files within both the count and the total byte limits. */
export function trimSnapshotWatchCacheFiles(
  files: readonly SnapshotWatchCacheFile[],
  maxFiles: number = SNAPSHOT_WATCH_CACHE_MAX_FILES,
  maxTotalBytes: number = SNAPSHOT_WATCH_CACHE_MAX_TOTAL_BYTES
): SnapshotWatchCacheFile[] {
  return keepNewest(files, (file) => utf8ByteLength(file.markdown), maxFiles, maxTotalBytes)
}

export function trimSnapshotWatchCacheRecords(
  records: readonly SnapshotWatchCacheRecord[],
  maxFiles: number = SNAPSHOT_WATCH_CACHE_MAX_FILES,
  maxTotalBytes: number = SNAPSHOT_WATCH_CACHE_MAX_TOTAL_BYTES
): SnapshotWatchCacheRecord[] {
  return keepNewest(records, (record) => record.bytes, maxFiles, maxTotalBytes)
}
