export const SNAPSHOT_WATCH_MARK_FULL = "[BMXt full] "
export const SNAPSHOT_WATCH_MARK_VIEW = "[BMXt view] "

export type SnapshotWatchCaptureMode = "full-document" | "viewport-stitch"

export function isSnapshotWatchCaptureMode(value: string): value is SnapshotWatchCaptureMode {
  return value === "full-document" || value === "viewport-stitch"
}

export function snapshotWatchTitleMark(mode: SnapshotWatchCaptureMode): string {
  if (mode === "full-document") {
    return SNAPSHOT_WATCH_MARK_FULL
  }
  return SNAPSHOT_WATCH_MARK_VIEW
}

export function stripSnapshotWatchTitleMark(title: string): string {
  if (title.startsWith(SNAPSHOT_WATCH_MARK_FULL)) {
    return title.slice(SNAPSHOT_WATCH_MARK_FULL.length)
  }
  if (title.startsWith(SNAPSHOT_WATCH_MARK_VIEW)) {
    return title.slice(SNAPSHOT_WATCH_MARK_VIEW.length)
  }
  return title
}

export function applySnapshotWatchTitleMark(title: string, mode: SnapshotWatchCaptureMode): string {
  return `${snapshotWatchTitleMark(mode)}${stripSnapshotWatchTitleMark(title)}`
}
