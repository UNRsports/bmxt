import { SNAPSHOT_CAPTURES, type SnapshotCapture } from "./snapshot-spec.gen.ts"

export const SNAPSHOT_WATCH_MARK = "[BMXt watch] "

export type SnapshotWatchCaptureMode = SnapshotCapture

export function isSnapshotWatchCaptureMode(value: string): value is SnapshotWatchCaptureMode {
  return (SNAPSHOT_CAPTURES as readonly string[]).includes(value)
}

export function snapshotWatchTitleMark(): string {
  return SNAPSHOT_WATCH_MARK
}

export function stripSnapshotWatchTitleMark(title: string): string {
  if (title.startsWith(SNAPSHOT_WATCH_MARK)) {
    return title.slice(SNAPSHOT_WATCH_MARK.length)
  }
  return title
}

export function applySnapshotWatchTitleMark(title: string): string {
  return `${SNAPSHOT_WATCH_MARK}${stripSnapshotWatchTitleMark(title)}`
}
