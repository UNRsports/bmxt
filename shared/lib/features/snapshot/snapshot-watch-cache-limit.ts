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

/** EN: Keep the newest cache files within both the count and the total byte limits. */
export function trimSnapshotWatchCacheFiles(
  files: readonly SnapshotWatchCacheFile[],
  maxFiles: number = SNAPSHOT_WATCH_CACHE_MAX_FILES,
  maxTotalBytes: number = SNAPSHOT_WATCH_CACHE_MAX_TOTAL_BYTES
): SnapshotWatchCacheFile[] {
  const kept: SnapshotWatchCacheFile[] = []
  let totalBytes = 0
  for (let index = files.length - 1; index >= 0; index -= 1) {
    const file = files[index]!
    const bytes = utf8ByteLength(file.markdown)
    if (kept.length >= maxFiles || totalBytes + bytes > maxTotalBytes) {
      break
    }
    kept.push(file)
    totalBytes += bytes
  }
  return kept.reverse()
}
