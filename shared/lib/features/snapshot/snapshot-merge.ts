/**
 * EN: Pure overlay/replace of snapshot documents onto an internal store.
 * JA: snapshot 文書を内部ストアへ重ねる／置き換える純関数。
 */

import type { SnapshotEntryMeta, SnapshotsInternalStore } from "./snapshot-types.ts"
import { isListedSnapshotFileName } from "./snapshot-bundle-layout.ts"
import { trimInternalStoreToCap } from "./snapshot-internal-store.ts"
import { isWritableSnapshot } from "./snapshot-markdown.ts"

export function mergeSnapshotStoreFromDocuments(
  store: SnapshotsInternalStore,
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>,
  protectedNames: ReadonlySet<string> = new Set()
): SnapshotsInternalStore {
  const files: Record<string, string> = { ...store.files }
  const byName = new Map<string, SnapshotEntryMeta>()
  for (const meta of store.entries) {
    byName.set(meta.fileName, meta)
  }
  for (const doc of docs) {
    if (!isListedSnapshotFileName(doc.meta.fileName)) {
      continue
    }
    const current = files[doc.meta.fileName]
    if (typeof current === "string" && !isWritableSnapshot(current)) {
      continue
    }
    files[doc.meta.fileName] = doc.markdown
    byName.set(doc.meta.fileName, doc.meta)
  }
  const entries = [...byName.values()]
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  return trimInternalStoreToCap({ version: 1, entries, files }, protectedNames)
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
    if (!isListedSnapshotFileName(doc.meta.fileName) || seen.has(doc.meta.fileName)) {
      continue
    }
    seen.add(doc.meta.fileName)
    out.push(doc)
  }
  for (const doc of bridge) {
    if (!isListedSnapshotFileName(doc.meta.fileName) || seen.has(doc.meta.fileName)) {
      continue
    }
    seen.add(doc.meta.fileName)
    out.push(doc)
  }
  return out
}

export function replaceSnapshotStoreFromDocuments(
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>,
  protectedNames: ReadonlySet<string> = new Set()
): SnapshotsInternalStore {
  const files: Record<string, string> = {}
  const entries: SnapshotEntryMeta[] = []
  for (const doc of docs) {
    if (!isListedSnapshotFileName(doc.meta.fileName)) {
      continue
    }
    files[doc.meta.fileName] = doc.markdown
    entries.push(doc.meta)
  }
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  return trimInternalStoreToCap({ version: 1, entries, files }, protectedNames)
}
