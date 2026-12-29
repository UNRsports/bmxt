import {
  isTransferCancelledError,
  setTransferBatch,
  throwIfTransferCancelled,
  type TransferScope
} from "../file-transfer/transfer-scope.ts"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import { isListedSnapshotFileName, snapshotIdForFileName } from "./snapshot-bundle-layout"
import { buildSnapshotFileName, uniquifySnapshotFileName } from "./snapshot-filename"
import { buildSnapshotMarkdown } from "./snapshot-markdown"
import {
  clearSnapshotsInternalStore,
  listInternalSnapshotRecords,
  loadProtectedSnapshotFileNames,
  readInternalSnapshotBody,
  readInternalSnapshotRecord,
  snapshotMetaOf,
  trimInternalEntriesToCap,
  truncateSnapshotBody,
  writeSnapshotToInternalStore
} from "./snapshot-internal-store"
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
  SnapshotEntryMeta,
  SnapshotSource
} from "./snapshot-types"

async function takenFileNames(): Promise<Set<string>> {
  const records = await listInternalSnapshotRecords()
  return new Set(records.map((record) => record.fileName))
}

export async function saveSnapshot(input: SnapshotSaveInput, scope?: TransferScope): Promise<SnapshotSaveResult> {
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
  let mirrorFailureReason: string | undefined
  try {
    await mirrorSnapshotOutward(fileName, markdown, meta, scope)
  } catch (error) {
    mirrorWriteFailed = true
    mirrorFailureReason = error instanceof Error ? error.message : String(error)
  }

  return {
    ok: true,
    fileName,
    path: fileName,
    title: meta.title,
    url: meta.url,
    mirrorWriteFailed,
    mirrorFailureReason
  }
}

async function mirrorSnapshotOutward(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta,
  scope: TransferScope | undefined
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
  await mirrorSnapshotToBridge(fileName, markdown, meta, scope)
}

export type SearchSnapshotSource = SnapshotSource & { store: "internal" | "bridge" }

async function internalSnapshotSources(): Promise<SnapshotSource[]> {
  const records = await listInternalSnapshotRecords()
  return records.map((record) => ({
    meta: snapshotMetaOf(record),
    path: record.fileName,
    read: () => readInternalSnapshotBody(record.fileName)
  }))
}

/**
 * EN: Snapshots to search, read one body at a time. Bridge files are included only when the
 *     internal store does not have them.
 * JA: 検索対象の snapshot。本体は 1 件ずつ読む。bridge のファイルは内部に無いものだけを含める。
 */
export async function listSnapshotSourcesForSearch(options?: {
  includeCliBridge?: boolean
  scope?: TransferScope
}): Promise<SearchSnapshotSource[]> {
  const internal: SearchSnapshotSource[] = (await internalSnapshotSources()).map((source) => ({
    ...source,
    store: "internal"
  }))
  if (options?.includeCliBridge !== true) {
    return internal
  }
  try {
    const { listBridgeSnapshotSources } = await import("./snapshot-bridge-store")
    const known = new Set(internal.map((source) => source.meta.fileName))
    const out = [...internal]
    for (const source of await listBridgeSnapshotSources(options.scope)) {
      if (known.has(source.meta.fileName)) {
        continue
      }
      known.add(source.meta.fileName)
      out.push({ ...source, store: "bridge" })
    }
    return out
  } catch (error) {
    if (isTransferCancelledError(error)) {
      throw error
    }
    return internal
  }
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
  const sources = await internalSnapshotSources()
  try {
    await mirrorRulesToDir(() => resolveExternalSnapshotsDir(bundle, true))
    if (sources.length === 0) {
      return { ok: true, migrated: 0 }
    }
    const migrated = await writeAllSnapshotsToExternalBundle(bundle, sources)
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
  const sources = await internalSnapshotSources()
  try {
    await mirrorRulesToDir(() => resolveVaultSnapshotsDir(vaultRoot, true))
    if (sources.length === 0) {
      return { ok: true, migrated: 0 }
    }
    const migrated = await writeAllSnapshotsToVault(vaultRoot, sources)
    return { ok: true, migrated }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}

export async function migrateSnapshotsInternalToBridge(scope?: TransferScope): Promise<SnapshotMigrationResult> {
  const sources = await internalSnapshotSources()
  try {
    const { mirrorAllSnapshotRulesToBridge } = await import("./snapshot-rule-mirror")
    await mirrorAllSnapshotRulesToBridge(scope)
    if (sources.length === 0) {
      return { ok: true, migrated: 0 }
    }
    const migrated = await mirrorAllSnapshotsToBridge(sources, scope)
    return { ok: true, migrated }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}

export async function reloadSnapshotsFromResolvedDestination(scope?: TransferScope): Promise<
  { ok: true; count: number } | { ok: false; message: string }
> {
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return { ok: true, count: 0 }
  }
  try {
    let sources: SnapshotSource[] | null = null
    if (dest === "vault") {
      const { listVaultSnapshotSources } = await import("./snapshot-vault-store")
      sources = await listVaultSnapshotSources()
    } else if (dest === "external") {
      const { listExternalSnapshotSources } = await import("./snapshot-external-store")
      sources = await listExternalSnapshotSources()
    } else {
      const { listBridgeSnapshotSources } = await import("./snapshot-bridge-store")
      sources = await listBridgeSnapshotSources(scope)
    }
    if (sources === null) {
      return { ok: false, message: "snapshot disk destination is unavailable" }
    }
    const count = await mergeInternalSnapshotsFromSources(sources, scope)
    const { reloadMirroredSnapshotRules } = await import("./snapshot-rule-mirror")
    const changedRules = await reloadMirroredSnapshotRules(scope)
    if (changedRules.length > 0) {
      const { stopSnapshotWatchesForRule } = await import("./snapshot-watch-runtime")
      for (const id of changedRules) {
        await stopSnapshotWatchesForRule(id)
      }
    }
    return { ok: true, count }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

export async function countInternalSnapshots(): Promise<number> {
  const records = await listInternalSnapshotRecords()
  return records.length
}

/**
 * EN: Overlay disk snapshots onto the internal canonical store one file at a time. Files that
 *     exist only internally are kept, so an empty disk listing cannot wipe the store.
 * JA: ディスク上の snapshot を 1 件ずつ内部正本へ重ねる。内部だけにあるファイルは残す。
 *     空のディスク一覧で内部ストアを消さない。
 */
export async function mergeInternalSnapshotsFromSources(
  sources: readonly SnapshotSource[],
  scope?: TransferScope
): Promise<number> {
  const protectedNames = await loadProtectedSnapshotFileNames()
  const current = await listInternalSnapshotRecords()
  const byName = new Map<string, SnapshotEntryMeta>()
  for (const record of current) {
    byName.set(record.fileName, snapshotMetaOf(record))
  }
  const listed = sources.filter((source) => isListedSnapshotFileName(source.meta.fileName))
  for (const source of listed) {
    byName.set(source.meta.fileName, source.meta)
  }
  const kept = new Set(
    trimInternalEntriesToCap([...byName.values()], protectedNames).map((meta) => meta.fileName)
  )
  let count = 0
  for (const [position, source] of listed.entries()) {
    throwIfTransferCancelled(scope)
    setTransferBatch(scope, position + 1, listed.length)
    const fileName = source.meta.fileName
    if (!kept.has(fileName)) {
      continue
    }
    const stored = await readInternalSnapshotRecord(fileName)
    if (stored !== null && !stored.writable) {
      continue
    }
    const markdown = await source.read()
    if (markdown === null) {
      continue
    }
    await writeSnapshotToInternalStore(fileName, markdown, source.meta)
    count += 1
  }
  setTransferBatch(scope, 1, 1)
  return count
}

export async function replaceInternalSnapshotsFromDocuments(
  docs: Array<{ meta: SnapshotEntryMeta; markdown: string }>
): Promise<void> {
  await clearSnapshotsInternalStore()
  const sources: SnapshotSource[] = docs.map((doc) => ({
    meta: doc.meta,
    path: doc.meta.fileName,
    read: async () => doc.markdown
  }))
  await mergeInternalSnapshotsFromSources(sources)
}
