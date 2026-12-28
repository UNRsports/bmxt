import type { SnapshotRuleStamp } from "./snapshot-rule-types.ts"

export type SnapshotWatchEntry = {
  url: string
  fileName: string
  title: string
  /** EN: Kept verbatim so an unknown capture can be listed and removed. */
  capture: string
  bodyText: string
  lastFullText: string
  lastFingerprint: string
  updatedAt: string
  capped: boolean
  rule?: SnapshotRuleStamp
  ruleMissing?: boolean
}

export type SnapshotWatchStore = {
  version: 1
  entries: SnapshotWatchEntry[]
}
