import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import { snapshotIdForFileName } from "./snapshot-bundle-layout"
import { buildSnapshotFileName, uniquifySnapshotFileName } from "./snapshot-filename"
import { buildSnapshotMarkdown } from "./snapshot-markdown"
import {
  internalSnapshotFileNames,
  listInternalSnapshotDocuments,
  loadProtectedSnapshotFileNames,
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
  resolveExternalSnapshotsDir,
  writeAllSnapshotsToExternalBundle,
  writeSnapshotToExternalDir
} from "./snapshot-external-store"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config"
import { resolveSnapshotDestination } from "./snapshot-destination"
import {
  resolveVaultSnapshotsDir,
  writeAllSnapshotsToVault,
  writeSnapshotToVaultDir
} from "./snapshot-vault-store"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence"
import { mirrorSnapshotToBridge, mirrorAllSnapshotsToBridge } from "./snapshot-bridge-store"
import type {
  SnapshotMigrationResult,
  SnapshotSaveInput,
  SnapshotSaveResult,
  SnapshotEntryMeta
} from "./snapshot-types"

async function takenFileNames(): Promise<Set<string>> {
  const store = await loadSnapshotsInternalStore()
  return internalSnapshotFileNames(store)
}

export async function saveSnapshot(input: SnapshotSaveInput): Promise<SnapshotSaveResult> {
  const savedAt = new Date().toISOString()
  const bodyText = truncateSnapshotBody(input.bodyText)
  const markdown = buildSnapshotMarkdown(
    { title: input.title, url: input.url, bodyText, rule: input.rule },
    savedAt
  )
  const taken = await takenFileNames()
  const fileName = uniquifySnapshotFileName(
    buildSnapshotFileName(input.title, input.url, savedAt),
    taken
  )
  const meta: SnapshotEntryMeta = {
    id: snapshotIdForFileName(fileName),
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
  const internal: SearchSnapshotDoc[] = listInternalSnapshotDocuments(store).map((doc) => ({
    ...doc,
    store: "internal"
  }))
  if (options?.includeCliBridge !== true) {
    return internal
  }
  try {
    const { listBridgeSnapshotDocuments } = await import("./snapshot-bridge-store")
    const bridge: SearchSnapshotDoc[] = (await listBridgeSnapshotDocuments()).map((doc) => ({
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

async function mirrorRulesToDir(open: () => Promise<FileSystemDirectoryHandle>): Promise<void> {
  const { listSnapshotRules } = await import("./snapshot-rule-store")
  if ((await listSnapshotRules()).length === 0) {
    return
  }
  const { mirrorAllSnapshotRulesToDir } = await import("./snapshot-rule-mirror")
  await mirrorAllSnapshotRulesToDir(await open())
}

export async function migrateSnapshotsInternalToExternal(
  bundle: FileSystemDirectoryHandle
): Promise<SnapshotMigrationResult> {
  const payload = await internalSnapshotPayload()
  try {
    await mirrorRulesToDir(() => resolveExternalSnapshotsDir(bundle, true))
    if (payload.length === 0) {
      return { ok: true, migrated: 0 }
    }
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
  try {
    await mirrorRulesToDir(() => resolveVaultSnapshotsDir(vaultRoot, true))
    if (payload.length === 0) {
      return { ok: true, migrated: 0 }
    }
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
  try {
    const { mirrorAllSnapshotRulesToBridge } = await import("./snapshot-rule-mirror")
    await mirrorAllSnapshotRulesToBridge()
    if (payload.length === 0) {
      return { ok: true, migrated: 0 }
    }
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
    await mergeInternalSnapshotsFromDocuments(docs)
    const { reloadMirroredSnapshotRules } = await import("./snapshot-rule-mirror")
    const changedRules = await reloadMirroredSnapshotRules()
    if (changedRules.length > 0) {
      const { stopSnapshotWatchesForRule } = await import("./snapshot-watch-runtime")
      for (const id of changedRules) {
        await stopSnapshotWatchesForRule(id)
      }
    }
    return { ok: true, count: docs.length }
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
  const protectedNames = await loadProtectedSnapshotFileNames()
  await saveSnapshotsInternalStore(mergeSnapshotStoreFromDocuments(store, docs, protectedNames))
}

export async function replaceInternalSnapshotsFromDocuments(
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>
): Promise<void> {
  const protectedNames = await loadProtectedSnapshotFileNames()
  await saveSnapshotsInternalStore(replaceSnapshotStoreFromDocuments(docs, protectedNames))
}
