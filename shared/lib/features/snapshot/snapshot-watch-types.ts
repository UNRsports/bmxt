import type { SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"

export type SnapshotWatchFragment = {
  capturedAt: string
  text: string
  scrollTop: number
}

export type SnapshotWatchEntry = {
  url: string
  fileName: string
  title: string
  capture: SnapshotWatchCaptureMode
  bodyText: string
  lastFullText: string
  lastFingerprint: string
  updatedAt: string
  fragments: SnapshotWatchFragment[]
  fullConfirmCount: number
  capped: boolean
}

export type SnapshotWatchStore = {
  version: 1
  entries: SnapshotWatchEntry[]
}
