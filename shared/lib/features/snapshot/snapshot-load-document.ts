/**
 * EN: Load one snapshot document by store + path from the local search set.
 * JA: ローカル検索対象から store + path で snapshot 文書を 1 件読む。
 */

import { parseSnapshotMarkdownMeta } from "./snapshot-markdown.ts"
import {
  parseSnapshotOpenStore,
  snapshotPathsMatch,
  type SnapshotOpenStore
} from "./snapshot-open-path.ts"
import { listSnapshotDocumentsForSearch } from "./snapshot-storage.ts"

export type LoadedSnapshotDocument = {
  store: SnapshotOpenStore
  path: string
  markdown: string
  title: string
  url: string
}

export async function loadSnapshotDocument(
  storeRaw: string,
  pathRaw: string,
  options?: { includeCliBridge?: boolean }
): Promise<LoadedSnapshotDocument | null> {
  const store = parseSnapshotOpenStore(storeRaw)
  const path = pathRaw.trim()
  if (store === null || path.length === 0) {
    return null
  }
  const docs = await listSnapshotDocumentsForSearch({
    includeCliBridge: options?.includeCliBridge === true || store === "bridge"
  })
  for (const doc of docs) {
    if (doc.store !== store) {
      continue
    }
    if (!snapshotPathsMatch(store, path, doc.path)) {
      continue
    }
    const meta = parseSnapshotMarkdownMeta(doc.markdown)
    const title = doc.meta.title.trim() || meta.title
    const url = doc.meta.url.trim() || meta.url
    return {
      store,
      path: doc.path,
      markdown: doc.markdown,
      title,
      url
    }
  }
  return null
}
