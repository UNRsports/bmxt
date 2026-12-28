export const SNAPSHOT_WATCH_MARK = "[BMXt watch] "
export const SNAPSHOT_WATCH_MARK_FULL = "[BMXt full] "
export const SNAPSHOT_WATCH_MARK_VIEW = "[BMXt view] "

export type SnapshotWatchCaptureMode = "body-diff" | "full-document" | "viewport-stitch"

export const SNAPSHOT_WATCH_CAPTURE_BODY_DIFF: SnapshotWatchCaptureMode = "body-diff"

export function isSnapshotWatchCaptureMode(value: string): value is SnapshotWatchCaptureMode {
  return value === "body-diff" || value === "full-document" || value === "viewport-stitch"
}

export function snapshotWatchTitleMark(): string {
  return SNAPSHOT_WATCH_MARK
}

export function stripSnapshotWatchTitleMark(title: string): string {
  if (title.startsWith(SNAPSHOT_WATCH_MARK)) {
    return title.slice(SNAPSHOT_WATCH_MARK.length)
  }
  if (title.startsWith(SNAPSHOT_WATCH_MARK_FULL)) {
    return title.slice(SNAPSHOT_WATCH_MARK_FULL.length)
  }
  if (title.startsWith(SNAPSHOT_WATCH_MARK_VIEW)) {
    return title.slice(SNAPSHOT_WATCH_MARK_VIEW.length)
  }
  return title
}

export function applySnapshotWatchTitleMark(title: string): string {
  return `${SNAPSHOT_WATCH_MARK}${stripSnapshotWatchTitleMark(title)}`
}
