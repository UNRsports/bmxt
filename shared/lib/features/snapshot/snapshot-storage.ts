import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import { buildSnapshotFileName, uniquifySnapshotFileName } from "./snapshot-filename"
import { buildSnapshotMarkdown } from "./snapshot-markdown"
import {
  internalSnapshotFileNames,
  listInternalSnapshotDocuments,
  loadSnapshotsInternalStore,
  saveSnapshotsInternalStore,
  truncateSnapshotBody,
  writeSnapshotToInternalStore
} from "./snapshot-internal-store"
import {
  mergeSnapshotDocumentsForSearch,
  mergeSnapshotStoreFromDocuments,
  replaceSnapshotStoreFromDocuments
} from "./snapshot-merge"
import {
  getExternalBundleHandleForSnapshots,
  writeAllSnapshotsToExternalBundle,
  writeSnapshotToExternalDir
} from "./snapshot-external-store"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config"
import { resolveSnapshotDestination } from "./snapshot-destination"
import {
  writeAllSnapshotsToVault,
  writeSnapshotToVaultDir
} from "./snapshot-vault-store"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence"
import { mirrorSnapshotToBridge, mirrorAllSnapshotsToBridge } from "./snapshot-bridge-store"
import { isSnapshotWatchSearchExcludedPath } from "./snapshot-watch-cache-path.ts"
import type {
  SnapshotMigrationResult,
  SnapshotSaveInput,
  SnapshotSaveResult,
  SnapshotEntryMeta
} from "./snapshot-types"

function newSnapshotId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `snap-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function takenFileNames(): Promise<Set<string>> {
  const store = await loadSnapshotsInternalStore()
  return internalSnapshotFileNames(store)
}

export async function saveSnapshot(input: SnapshotSaveInput): Promise<SnapshotSaveResult> {
  const savedAt = new Date().toISOString()
  const bodyText = truncateSnapshotBody(input.bodyText)
  const markdown = buildSnapshotMarkdown(
    { title: input.title, url: input.url, bodyText },
    savedAt
  )
  const taken = await takenFileNames()
  const fileName = uniquifySnapshotFileName(
    buildSnapshotFileName(input.title, input.url, savedAt),
    taken
  )
  const meta: SnapshotEntryMeta = {
    id: newSnapshotId(),
    fileName,
    title: input.title.trim() || "(no title)",
    url: input.url.trim(),
    savedAt
  }

  await writeSnapshotToInternalStore(fileName, markdown, meta)

  let mirrorWriteFailed = false
  try {
    await mirrorSnapshotOutward(fileName, markdown, meta)
  } catch {
    mirrorWriteFailed = true
  }

  return {
    ok: true,
    fileName,
    path: fileName,
    title: meta.title,
    url: meta.url,
    mirrorWriteFailed
  }
}

async function mirrorSnapshotOutward(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta
): Promise<void> {
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return
  }
  if (dest === "vault") {
    const vaultRoot = await getSnapshotVaultDirectoryHandle()
    if (!vaultRoot) {
      throw new Error("obsidian vault directory handle missing")
    }
    await writeSnapshotToVaultDir(vaultRoot, fileName, markdown, meta)
    return
  }
  if (dest === "external") {
    const bundle = await getExternalBundleHandleForSnapshots()
    if (!bundle) {
      throw new Error("external directory handle missing")
    }
    await writeSnapshotToExternalDir(bundle, fileName, markdown, meta)
    return
  }
  await mirrorSnapshotToBridge(fileName, markdown, meta)
}

export async function listSnapshotDocumentsForSearch(options?: {
  includeCliBridge?: boolean
}): Promise<
  Array<{
    meta: SnapshotEntryMeta
    markdown: string
    path: string
    store: "internal" | "bridge"
  }>
> {
  const store = await loadSnapshotsInternalStore()
  type SearchSnapshotDoc = {
    meta: SnapshotEntryMeta
    markdown: string
    path: string
    store: "internal" | "bridge"
  }
  const internal: SearchSnapshotDoc[] = listInternalSnapshotDocuments(store)
    .filter((doc) => !isSnapshotWatchSearchExcludedPath(doc.path, doc.meta.fileName))
    .map((doc) => ({
      ...doc,
      store: "internal"
    }))
  if (options?.includeCliBridge !== true) {
    return internal
  }
  try {
    const { listBridgeSnapshotDocuments } = await import("./snapshot-bridge-store")
    const bridge: SearchSnapshotDoc[] = (await listBridgeSnapshotDocuments())
      .filter((doc) => !isSnapshotWatchSearchExcludedPath(doc.path, doc.meta.fileName))
      .map((doc) => ({
        ...doc,
        store: "bridge"
      }))
    return mergeSnapshotDocumentsForSearch(internal, bridge)
  } catch {
    return internal
  }
}

async function internalSnapshotPayload(): Promise<
  Array<{ fileName: string; markdown: string; meta: SnapshotEntryMeta }>
> {
  const store = await loadSnapshotsInternalStore()
  return listInternalSnapshotDocuments(store).map((doc) => ({
    fileName: doc.meta.fileName,
    markdown: doc.markdown,
    meta: doc.meta
  }))
}

export async function migrateSnapshotsInternalToExternal(
  bundle: FileSystemDirectoryHandle
): Promise<SnapshotMigrationResult> {
  const payload = await internalSnapshotPayload()
  if (payload.length === 0) {
    return { ok: true, migrated: 0 }
  }
  try {
    const migrated = await writeAllSnapshotsToExternalBundle(bundle, payload)
    return { ok: true, migrated }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}

export async function migrateSnapshotsInternalToVault(
  vaultRoot: FileSystemDirectoryHandle
): Promise<SnapshotMigrationResult> {
  const payload = await internalSnapshotPayload()
  if (payload.length === 0) {
    return { ok: true, migrated: 0 }
  }
  try {
    const migrated = await writeAllSnapshotsToVault(vaultRoot, payload)
    return { ok: true, migrated }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}

export async function migrateSnapshotsInternalToBridge(): Promise<SnapshotMigrationResult> {
  const payload = await internalSnapshotPayload()
  if (payload.length === 0) {
    return { ok: true, migrated: 0 }
  }
  try {
    const migrated = await mirrorAllSnapshotsToBridge(payload)
    return { ok: true, migrated }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}

export async function reloadSnapshotsFromResolvedDestination(): Promise<
  { ok: true; count: number } | { ok: false; message: string }
> {
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return { ok: true, count: 0 }
  }
  try {
    let docs: Array<{ meta: SnapshotEntryMeta; markdown: string; path: string }> | null = null
    if (dest === "vault") {
      const { listVaultSnapshotDocuments } = await import("./snapshot-vault-store")
      docs = await listVaultSnapshotDocuments()
    } else if (dest === "external") {
      const { listExternalSnapshotDocuments } = await import("./snapshot-external-store")
      docs = await listExternalSnapshotDocuments()
    } else {
      const { listBridgeSnapshotDocuments } = await import("./snapshot-bridge-store")
      docs = await listBridgeSnapshotDocuments()
    }
    if (docs === null) {
      return { ok: false, message: "snapshot disk destination is unavailable" }
    }
    const kept = docs.filter((doc) => !isSnapshotWatchSearchExcludedPath(doc.path, doc.meta.fileName))
    await mergeInternalSnapshotsFromDocuments(kept)
    return { ok: true, count: kept.length }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

export async function countInternalSnapshots(): Promise<number> {
  const store = await loadSnapshotsInternalStore()
  return store.entries.length
}

/**
 * EN: Overlay disk snapshots onto the internal canonical store. Files that exist only
 *     internally are kept, so an empty disk listing cannot wipe `bmxt_snapshots_v1`.
 * JA: ディスク上の snapshot を内部正本へ重ねる。内部だけにあるファイルは残す。
 *     空のディスク一覧で `bmxt_snapshots_v1` を消さない。
 */
export async function mergeInternalSnapshotsFromDocuments(
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>
): Promise<void> {
  const store = await loadSnapshotsInternalStore()
  await saveSnapshotsInternalStore(mergeSnapshotStoreFromDocuments(store, docs))
}

export async function replaceInternalSnapshotsFromDocuments(
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>
): Promise<void> {
  await saveSnapshotsInternalStore(replaceSnapshotStoreFromDocuments(docs))
}
