import type { TransferWriteOptions } from "../file-transfer/transfer-options.ts"
import {
  isTransferCancelledError,
  setTransferBatch,
  throwIfTransferCancelled,
  type TransferScope
} from "../file-transfer/transfer-scope.ts"
import {
  SNAPSHOTS_BUNDLE_DIR,
  SNAPSHOTS_INDEX_JSON_NAME,
  isListedSnapshotFileName,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import type { SnapshotEntryMeta, SnapshotSource, SnapshotsIndexJson } from "./snapshot-types"
import {
  resolveStorageBridgePeer,
  storageBridgeGetFile,
  storageBridgeListFiles,
  storageBridgePutFile,
  type StorageBridgePeer
} from "../setting/storage-bridge-client.ts"

const UNKNOWN_SPEC_VERSION = "unknown_spec_version"
const UNKNOWN_STORE_VERSION = "unknown_store_version"

function snapshotRelPath(fileName: string): string {
  return `${SNAPSHOTS_BUNDLE_DIR}/${fileName}`
}

function indexRelPath(): string {
  return `${SNAPSHOTS_BUNDLE_DIR}/${SNAPSHOTS_INDEX_JSON_NAME}`
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function parseIndexJson(raw: unknown): SnapshotsIndexJson {
  if (!raw || typeof raw !== "object") {
    return { version: 1, entries: [] }
  }
  const o = raw as Partial<SnapshotsIndexJson>
  if (o.version !== 1 || !Array.isArray(o.entries)) {
    return { version: 1, entries: [] }
  }
  const entries: SnapshotEntryMeta[] = []
  for (const item of o.entries) {
    if (!item || typeof item !== "object") {
      continue
    }
    const e = item as Partial<SnapshotEntryMeta>
    if (
      typeof e.id === "string" &&
      typeof e.fileName === "string" &&
      typeof e.title === "string" &&
      typeof e.url === "string" &&
      typeof e.savedAt === "string"
    ) {
      entries.push({
        id: e.id,
        fileName: e.fileName,
        title: e.title,
        url: e.url,
        savedAt: e.savedAt
      })
    }
  }
  return { version: 1, entries }
}

async function bridgePeer(): Promise<StorageBridgePeer> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  return resolved.peer
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * EN: The CLI checks the stored version and records the index entry itself (todo §51).
 * JA: 保存済みの版の確認と index への記録は CLI が行う（todo §51）。
 */
async function putSnapshot(
  peer: StorageBridgePeer,
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta,
  scope: TransferScope | undefined
): Promise<void> {
  const options: TransferWriteOptions = {
    scope,
    stored: { kind: "snapshot", fileName },
    index: { title: meta.title, url: meta.url, savedAt: meta.savedAt }
  }
  try {
    await storageBridgePutFile(peer, snapshotRelPath(fileName), encodeUtf8(markdown), options)
  } catch (error) {
    const message = errorMessage(error)
    if (message === UNKNOWN_SPEC_VERSION) {
      throw new Error(`snapshot has an unknown spec version: ${fileName}`)
    }
    if (message === UNKNOWN_STORE_VERSION) {
      throw new UnknownSnapshotStoreVersionError(indexRelPath())
    }
    throw error
  }
}

export async function mirrorSnapshotToBridge(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta,
  scope?: TransferScope
): Promise<void> {
  await putSnapshot(await bridgePeer(), fileName, markdown, meta, scope)
}

export async function mirrorAllSnapshotsToBridge(
  sources: readonly SnapshotSource[],
  scope?: TransferScope
): Promise<number> {
  const peer = await bridgePeer()
  let written = 0
  for (const [position, source] of sources.entries()) {
    throwIfTransferCancelled(scope)
    setTransferBatch(scope, position + 1, sources.length)
    const markdown = await source.read()
    if (markdown === null) {
      continue
    }
    try {
      await putSnapshot(peer, source.meta.fileName, markdown, source.meta, scope)
      written += 1
    } catch (error) {
      if (errorMessage(error).startsWith("snapshot has an unknown spec version")) {
        continue
      }
      throw error
    }
  }
  setTransferBatch(scope, 1, 1)
  return written
}

async function readBridgeSnapshot(
  peer: StorageBridgePeer,
  rel: string,
  scope: TransferScope | undefined
): Promise<string | null> {
  const bytes = await storageBridgeGetFile(peer, rel, scope)
  return bytes === null ? null : new TextDecoder().decode(bytes)
}

/** EN: Bridge snapshots listed in the index. Bodies are fetched by `read`. */
export async function listBridgeSnapshotSources(scope?: TransferScope): Promise<SnapshotSource[]> {
  const peer = await bridgePeer()
  const files = new Set(await storageBridgeListFiles(peer, scope))
  const indexBytes = await storageBridgeGetFile(peer, indexRelPath(), scope)
  let index: SnapshotsIndexJson = { version: 1, entries: [] }
  if (indexBytes !== null) {
    try {
      index = parseIndexJson(JSON.parse(new TextDecoder().decode(indexBytes)))
    } catch {
      index = { version: 1, entries: [] }
    }
  }
  const out: SnapshotSource[] = []
  for (const meta of index.entries) {
    if (!isListedSnapshotFileName(meta.fileName)) {
      continue
    }
    const rel = snapshotRelPath(meta.fileName)
    if (!files.has(rel)) {
      continue
    }
    out.push({ meta, path: rel, read: () => readBridgeSnapshot(peer, rel, scope) })
  }
  return out
}

/** EN: One bridge snapshot by file name, without fetching any other body. */
export async function readBridgeSnapshotSource(
  fileName: string,
  scope?: TransferScope
): Promise<SnapshotSource | null> {
  if (!isListedSnapshotFileName(fileName)) {
    return null
  }
  try {
    const sources = await listBridgeSnapshotSources(scope)
    return sources.find((source) => source.meta.fileName === fileName) ?? null
  } catch (error) {
    if (isTransferCancelledError(error)) {
      throw error
    }
    return null
  }
}
