/**
 * EN: Load one snapshot document by store + path from the local search set.
 * JA: ローカル検索対象から store + path で snapshot 文書を 1 件読む。
 */

import type { TransferScope } from "../file-transfer/transfer-scope.ts"
import { SNAPSHOTS_BUNDLE_DIR } from "./snapshot-bundle-layout.ts"
import {
  readInternalSnapshotBody,
  readInternalSnapshotRecord,
  snapshotMetaOf
} from "./snapshot-internal-store.ts"
import { parseSnapshotMarkdownMeta } from "./snapshot-markdown.ts"
import {
  parseSnapshotOpenStore,
  snapshotPathCandidates,
  type SnapshotOpenStore
} from "./snapshot-open-path.ts"
import type { SnapshotEntryMeta } from "./snapshot-types.ts"

export type LoadedSnapshotDocument = {
  store: SnapshotOpenStore
  path: string
  fileName: string
  markdown: string
  title: string
  url: string
}

function fileNameFor(store: SnapshotOpenStore, path: string): string | null {
  const prefix = `${SNAPSHOTS_BUNDLE_DIR}/`
  for (const candidate of snapshotPathCandidates(store, path)) {
    if (store === "internal" && !candidate.includes("/")) {
      return candidate
    }
    if (store === "bridge" && candidate.startsWith(prefix)) {
      const name = candidate.slice(prefix.length)
      if (!name.includes("/")) {
        return name
      }
    }
  }
  return null
}

function loaded(
  store: SnapshotOpenStore,
  path: string,
  entry: SnapshotEntryMeta,
  markdown: string
): LoadedSnapshotDocument {
  const meta = parseSnapshotMarkdownMeta(markdown)
  return {
    store,
    path,
    fileName: entry.fileName,
    markdown,
    title: entry.title.trim() || meta.title,
    url: entry.url.trim() || meta.url
  }
}

export async function loadSnapshotDocument(
  storeRaw: string,
  pathRaw: string,
  options?: { includeCliBridge?: boolean; scope?: TransferScope }
): Promise<LoadedSnapshotDocument | null> {
  const store = parseSnapshotOpenStore(storeRaw)
  const path = pathRaw.trim()
  if (store === null || path.length === 0) {
    return null
  }
  const fileName = fileNameFor(store, path)
  if (fileName === null) {
    return null
  }
  const internal = await readInternalSnapshotRecord(fileName)
  if (store === "internal") {
    if (internal === null) {
      return null
    }
    const markdown = await readInternalSnapshotBody(fileName)
    return markdown === null ? null : loaded(store, fileName, snapshotMetaOf(internal), markdown)
  }
  // EN: The search set shows the internal copy when both stores have the file.
  if (internal !== null) {
    return null
  }
  const { readBridgeSnapshotSource } = await import("./snapshot-bridge-store.ts")
  const source = await readBridgeSnapshotSource(fileName, options?.scope)
  if (source === null) {
    return null
  }
  const markdown = await source.read()
  return markdown === null ? null : loaded(store, source.path, source.meta, markdown)
}
