import { utf8ByteLength } from "../format/utf8-text.ts"
import { SNAPSHOT_WATCH_CACHE_KEY } from "../extension-storage/keys.ts"
import { WATCH_TRANSFER_SCOPE, type TransferScope } from "../file-transfer/transfer-scope.ts"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config.ts"
import {
  resolveStorageBridgePeer,
  storageBridgePutFile
} from "../setting/storage-bridge-client.ts"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config.ts"
import { resolveSnapshotDestination } from "./snapshot-destination.ts"
import { getExternalBundleHandleForSnapshots, resolveExternalSnapshotsDir } from "./snapshot-external-store.ts"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence.ts"
import { resolveVaultSnapshotsDir } from "./snapshot-vault-store.ts"
import {
  SNAPSHOTS_CACHE_DIR,
  snapshotCacheRelPath,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import {
  isSnapshotDbWritable,
  snapshotDb,
  withSnapshotDbLock,
  type SnapshotDbBackend,
  type SnapshotDbWrite
} from "./snapshot-db.ts"
import { dropLegacySnapshotWatchCache } from "./snapshot-legacy-migration.ts"
import { SNAPSHOT_CAPTURE_DEFAULT } from "./snapshot-spec.gen.ts"
import {
  trimSnapshotWatchCacheRecords,
  type SnapshotWatchCacheRecord
} from "./snapshot-watch-cache-limit.ts"
import {
  buildSnapshotWatchCacheFileName,
  isCurrentSnapshotWatchCacheFileName,
  isSnapshotWatchCacheFileName
} from "./snapshot-watch-filename.ts"
import {
  buildSnapshotWatchCacheMarkdown,
  snapshotWatchCacheMarkdownBody
} from "./snapshot-watch-markdown.ts"
import { hasSnapshotRuleStamp } from "./snapshot-markdown.ts"
import type { SnapshotRuleStamp } from "./snapshot-rule-types.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

export type { SnapshotWatchCacheFile } from "./snapshot-watch-cache-limit.ts"

async function cacheDb(): Promise<SnapshotDbBackend> {
  if (!(await isSnapshotDbWritable()) || !(await dropLegacySnapshotWatchCache())) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOT_WATCH_CACHE_KEY)
  }
  return await snapshotDb()
}

function parseCacheRecord(raw: unknown): SnapshotWatchCacheRecord | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const o = raw as Partial<SnapshotWatchCacheRecord>
  if (
    typeof o.url !== "string" ||
    typeof o.fileName !== "string" ||
    typeof o.capturedAt !== "string" ||
    typeof o.bytes !== "number" ||
    !isSnapshotWatchCacheFileName(o.fileName)
  ) {
    return null
  }
  return { url: o.url, fileName: o.fileName, capturedAt: o.capturedAt, bytes: o.bytes }
}

async function recordsFor(db: SnapshotDbBackend, url: string): Promise<SnapshotWatchCacheRecord[]> {
  const records: SnapshotWatchCacheRecord[] = []
  for (const raw of await db.all("cache_meta")) {
    const record = parseCacheRecord(raw)
    if (record !== null && record.url === url) {
      records.push(record)
    }
  }
  records.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  return records
}

function deleteWrites(fileName: string): SnapshotDbWrite[] {
  return [
    { kind: "delete", store: "cache_meta", key: fileName },
    { kind: "delete", store: "cache_body", key: fileName }
  ]
}

export async function readSnapshotWatchCacheMarkdown(fileName: string): Promise<string | null> {
  if (!isSnapshotWatchCacheFileName(fileName)) {
    return null
  }
  const db = await cacheDb()
  const body = await db.get("cache_body", fileName)
  return typeof body === "string" ? body : null
}

/** EN: Text of one cache file, or "" when it is gone. */
export async function readSnapshotWatchCacheText(fileName: string): Promise<string> {
  if (fileName.length === 0) {
    return ""
  }
  const markdown = await readSnapshotWatchCacheMarkdown(fileName)
  return markdown === null ? "" : snapshotWatchCacheMarkdownBody(markdown)
}

async function writeCacheFileToDir(
  snapshotsDir: FileSystemDirectoryHandle,
  fileName: string,
  markdown: string
): Promise<void> {
  const cacheDir = await snapshotsDir.getDirectoryHandle(SNAPSHOTS_CACHE_DIR, { create: true })
  const fileHandle = await cacheDir.getFileHandle(fileName, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(markdown)
  await writable.close()
}

async function removeCacheFilesFromDir(
  snapshotsDir: FileSystemDirectoryHandle,
  fileNames: readonly string[]
): Promise<void> {
  let cacheDir: FileSystemDirectoryHandle
  try {
    cacheDir = await snapshotsDir.getDirectoryHandle(SNAPSHOTS_CACHE_DIR, { create: false })
  } catch {
    return
  }
  for (const fileName of fileNames) {
    try {
      await cacheDir.removeEntry(fileName)
    } catch {
      /* missing cache file is already gone */
    }
  }
}

async function mirrorCacheMarkdown(fileName: string, markdown: string, scope: TransferScope): Promise<void> {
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
    const snapshotsDir = await resolveVaultSnapshotsDir(vaultRoot, true)
    await writeCacheFileToDir(snapshotsDir, fileName, markdown)
    return
  }
  if (dest === "external") {
    const bundle = await getExternalBundleHandleForSnapshots()
    if (!bundle) {
      throw new Error("external directory handle missing")
    }
    const snapshotsDir = await resolveExternalSnapshotsDir(bundle, true)
    await writeCacheFileToDir(snapshotsDir, fileName, markdown)
    return
  }
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  await storageBridgePutFile(
    resolved.peer,
    snapshotCacheRelPath(fileName),
    new TextEncoder().encode(markdown),
    { scope, stored: { kind: "cache", fileName } }
  )
}

async function deleteMirroredCacheFiles(fileNames: readonly string[], scope: TransferScope): Promise<void> {
  if (fileNames.length === 0) {
    return
  }
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return
  }
  if (dest === "vault") {
    const vaultRoot = await getSnapshotVaultDirectoryHandle()
    if (!vaultRoot) {
      return
    }
    try {
      const snapshotsDir = await resolveVaultSnapshotsDir(vaultRoot, false)
      await removeCacheFilesFromDir(snapshotsDir, fileNames)
    } catch {
      return
    }
    return
  }
  if (dest === "external") {
    const bundle = await getExternalBundleHandleForSnapshots()
    if (!bundle) {
      return
    }
    try {
      const snapshotsDir = await resolveExternalSnapshotsDir(bundle, false)
      await removeCacheFilesFromDir(snapshotsDir, fileNames)
    } catch {
      return
    }
    return
  }
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    return
  }
  for (const fileName of fileNames) {
    await storageBridgePutFile(resolved.peer, snapshotCacheRelPath(fileName), new Uint8Array(), { scope })
  }
}

export async function listSnapshotWatchCacheTexts(
  urlRaw: string,
  capture: string = SNAPSHOT_CAPTURE_DEFAULT,
  rule?: SnapshotRuleStamp,
  maxBytes: number = Number.POSITIVE_INFINITY
): Promise<string[]> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return []
  }
  const db = await cacheDb()
  const records = await recordsFor(db, url)
  const texts: string[] = []
  let used = 0
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index]!
    if (!isCurrentSnapshotWatchCacheFileName(record.fileName, url, capture)) {
      continue
    }
    if (texts.length > 0 && used + record.bytes > maxBytes) {
      break
    }
    const markdown = await db.get("cache_body", record.fileName)
    if (typeof markdown !== "string" || !hasSnapshotRuleStamp(markdown, rule)) {
      continue
    }
    const body = snapshotWatchCacheMarkdownBody(markdown)
    if (body.length > 0) {
      texts.push(body)
      used += record.bytes
    }
  }
  return texts.reverse()
}

export async function appendSnapshotWatchCacheFile(input: {
  url: string
  capturedAt: string
  text: string
  capture?: string
  rule?: SnapshotRuleStamp
  scope?: TransferScope
}): Promise<{ fileName: string; mirrorWriteFailed: boolean; mirrorFailureReason?: string }> {
  const url = normalizeSnapshotWatchUrl(input.url)
  if (!url) {
    throw new Error("bad watch cache url")
  }
  const capture = input.capture ?? SNAPSHOT_CAPTURE_DEFAULT
  const scope = input.scope ?? WATCH_TRANSFER_SCOPE
  const fileName = buildSnapshotWatchCacheFileName(url, input.capturedAt, capture)
  const markdown = buildSnapshotWatchCacheMarkdown({
    url,
    capturedAt: input.capturedAt,
    text: input.text,
    capture,
    rule: input.rule
  })
  const record: SnapshotWatchCacheRecord = {
    url,
    fileName,
    capturedAt: input.capturedAt,
    bytes: utf8ByteLength(markdown)
  }
  const db = await cacheDb()
  const dropped = await withSnapshotDbLock(async () => {
    const others = (await recordsFor(db, url)).filter((item) => item.fileName !== fileName)
    const kept = new Set(trimSnapshotWatchCacheRecords([...others, record]).map((item) => item.fileName))
    const gone = others.filter((item) => !kept.has(item.fileName)).map((item) => item.fileName)
    const writes: SnapshotDbWrite[] = kept.has(fileName)
      ? [
          { kind: "put", store: "cache_meta", key: fileName, value: record },
          { kind: "put", store: "cache_body", key: fileName, value: markdown }
        ]
      : []
    for (const name of gone) {
      writes.push(...deleteWrites(name))
    }
    await db.write(writes)
    return gone
  })
  let mirrorWriteFailed = false
  let mirrorFailureReason: string | undefined
  try {
    await mirrorCacheMarkdown(fileName, markdown, scope)
    if (dropped.length > 0) {
      await deleteMirroredCacheFiles(dropped, scope)
    }
  } catch (error) {
    console.warn(`[bmxt-snapshot-watch] cache mirror write failed for ${fileName}:`, error)
    mirrorWriteFailed = true
    mirrorFailureReason = error instanceof Error ? error.message : String(error)
  }
  return { fileName, mirrorWriteFailed, mirrorFailureReason }
}

export async function clearSnapshotWatchCacheFiles(
  urlRaw: string,
  scope: TransferScope = WATCH_TRANSFER_SCOPE
): Promise<void> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return
  }
  const db = await cacheDb()
  const names = await withSnapshotDbLock(async () => {
    const current = (await recordsFor(db, url)).map((record) => record.fileName)
    await db.write(current.flatMap(deleteWrites))
    return current
  })
  if (names.length === 0) {
    return
  }
  try {
    await deleteMirroredCacheFiles(names, scope)
  } catch {
    /* internal cache is already cleared */
  }
}
