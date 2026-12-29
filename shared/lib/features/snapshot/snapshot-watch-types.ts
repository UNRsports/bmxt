import type { SnapshotRuleStamp } from "./snapshot-rule-types.ts"

/**
 * EN: One watch registration. The merged text is the snapshot file `fileName`; the latest
 *     capture is the cache file `lastCacheFileName` (todo §51).
 * JA: 監視登録 1 件。統合本文は snapshot ファイル `fileName`、直前の取得は cache ファイル
 *     `lastCacheFileName` を参照する（todo §51）。
 */
export type SnapshotWatchEntry = {
  url: string
  fileName: string
  title: string
  /** EN: Kept verbatim so an unknown capture can be listed and removed. */
  capture: string
  lastCacheFileName: string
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
