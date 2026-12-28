import { SNAPSHOT_WATCH_CAPTURE_BODY_DIFF, type SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"

/** EN: §43 uses one capture path. Kept so older callers compile during the transition. */
export async function classifySnapshotWatchCapture(_input: {
  facts: SnapshotWatchPageFacts
  previousMode?: SnapshotWatchCaptureMode
  linesDisappeared?: boolean
  restoreFullReady?: boolean
}): Promise<SnapshotWatchCaptureMode> {
  return SNAPSHOT_WATCH_CAPTURE_BODY_DIFF
}
