/**
 * EN: Move the old `chrome.storage.local` snapshot stores into IndexedDB once (todo §51).
 *     Each old key is removed only after its copy was read back, so an interrupted move reruns.
 * JA: 旧 `chrome.storage.local` の snapshot ストアを初回に IndexedDB へ移す（todo §51）。
 *     写しを読み戻して確かめてから旧キーを消すので、途中で止まっても再実行できる。
 */

import { SNAPSHOT_WATCH_CACHE_KEY } from "../extension-storage/keys.ts"
import { hasUnknownSnapshotStoreVersion } from "./snapshot-bundle-layout.ts"
import { snapshotDb, withSnapshotDbLock, type SnapshotDbBackend } from "./snapshot-db.ts"

export type LegacyMover = (db: SnapshotDbBackend, raw: unknown) => Promise<void>

const HOLDER_KEY = "__bmxt_snapshot_legacy_checked__" as const

type CheckedHolder = { checked: Set<string> }

function checked(): Set<string> {
  const globalRef = globalThis as typeof globalThis & { [HOLDER_KEY]?: CheckedHolder }
  const existing = globalRef[HOLDER_KEY]
  if (existing !== undefined) {
    return existing.checked
  }
  const created: CheckedHolder = { checked: new Set() }
  globalRef[HOLDER_KEY] = created
  return created.checked
}

export function resetLegacySnapshotCheckForTests(): void {
  checked().clear()
}

/** EN: False when the old key holds a store version this build does not know. */
export async function isLegacySnapshotKeyKnown(key: string): Promise<boolean> {
  if (checked().has(key)) {
    return true
  }
  const stored = await chrome.storage.local.get(key)
  return !hasUnknownSnapshotStoreVersion(stored[key])
}

/** EN: Returns false when the old key is of an unknown version and was left alone. */
export async function migrateLegacySnapshotKey(key: string, move: LegacyMover): Promise<boolean> {
  if (checked().has(key)) {
    return true
  }
  const stored = await chrome.storage.local.get(key)
  if (stored[key] === undefined) {
    checked().add(key)
    return true
  }
  if (hasUnknownSnapshotStoreVersion(stored[key])) {
    return false
  }
  const db = await snapshotDb()
  return await withSnapshotDbLock(async () => {
    const again = await chrome.storage.local.get(key)
    const raw: unknown = again[key]
    if (raw === undefined) {
      checked().add(key)
      return true
    }
    if (hasUnknownSnapshotStoreVersion(raw)) {
      return false
    }
    await move(db, raw)
    await chrome.storage.local.remove(key)
    checked().add(key)
    return true
  })
}

export async function dropLegacySnapshotWatchCache(): Promise<boolean> {
  return await migrateLegacySnapshotKey(SNAPSHOT_WATCH_CACHE_KEY, async () => undefined)
}
