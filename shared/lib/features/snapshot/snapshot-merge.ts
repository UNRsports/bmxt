/**
 * EN: Pure overlay/replace of snapshot documents onto an internal store.
 * JA: snapshot 文書を内部ストアへ重ねる／置き換える純関数。
 */

import { MAX_INTERNAL_SNAPSHOT_FILES } from "../extension-storage/keys.ts"
import type { SnapshotEntryMeta, SnapshotsInternalStore } from "./snapshot-types.ts"

function trimStore(store: SnapshotsInternalStore): SnapshotsInternalStore {
  if (store.entries.length <= MAX_INTERNAL_SNAPSHOT_FILES) {
    return store
  }
  const pinned = store.entries.filter((entry) => entry.fileName.startsWith("watch-"))
  const rest = store.entries.filter((entry) => !entry.fileName.startsWith("watch-"))
  const sorted = [...rest].sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  const room = Math.max(0, MAX_INTERNAL_SNAPSHOT_FILES - pinned.length)
  const kept = [...pinned, ...sorted.slice(0, room)]
  const keptNames = new Set(kept.map((e) => e.fileName))
  const files: Record<string, string> = {}
  for (const name of keptNames) {
    const content = store.files[name]
    if (typeof content === "string") {
      files[name] = content
    }
  }
  return { version: 1, entries: kept, files }
}

export function mergeSnapshotStoreFromDocuments(
  store: SnapshotsInternalStore,
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>
): SnapshotsInternalStore {
  const files: Record<string, string> = { ...store.files }
  const byName = new Map<string, SnapshotEntryMeta>()
  for (const meta of store.entries) {
    byName.set(meta.fileName, meta)
  }
  for (const doc of docs) {
    if (doc.meta.fileName.includes("/") || doc.meta.fileName.startsWith("watchfrag-")) {
      continue
    }
    const existing = byName.get(doc.meta.fileName)
    if (existing && existing.savedAt > doc.meta.savedAt) {
      continue
    }
    files[doc.meta.fileName] = doc.markdown
    byName.set(doc.meta.fileName, doc.meta)
  }
  const entries = [...byName.values()]
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  return trimStore({ version: 1, entries, files })
}

/**
 * EN: Union internal snapshot documents with CLI bridge copies. Same fileName keeps the internal copy.
 * JA: 内部 snapshot と CLI bridge の写しを合わせる。同じ fileName は内部を残す。
 */
export function mergeSnapshotDocumentsForSearch<
  T extends { meta: SnapshotEntryMeta; markdown: string; path: string }
>(internal: T[], bridge: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const doc of internal) {
    if (seen.has(doc.meta.fileName)) {
      continue
    }
    seen.add(doc.meta.fileName)
    out.push(doc)
  }
  for (const doc of bridge) {
    if (seen.has(doc.meta.fileName)) {
      continue
    }
    seen.add(doc.meta.fileName)
    out.push(doc)
  }
  return out
}

export function replaceSnapshotStoreFromDocuments(
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>
): SnapshotsInternalStore {
  const files: Record<string, string> = {}
  const entries: SnapshotEntryMeta[] = []
  for (const doc of docs) {
    if (doc.meta.fileName.includes("/") || doc.meta.fileName.startsWith("watchfrag-")) {
      continue
    }
    files[doc.meta.fileName] = doc.markdown
    entries.push(doc.meta)
  }
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  return trimStore({ version: 1, entries, files })
}
