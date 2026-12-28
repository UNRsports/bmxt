import { SNAPSHOT_WATCH_CACHE_KEY } from "../extension-storage/keys.ts"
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
  hasUnknownSnapshotStoreVersion,
  snapshotCacheRelPath,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import { SNAPSHOT_CAPTURE_DEFAULT } from "./snapshot-spec.gen.ts"
import {
  trimSnapshotWatchCacheFiles,
  type SnapshotWatchCacheFile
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

export type { SnapshotWatchCacheFile }

type CacheStore = {
  version: 1
  byUrl: Record<string, SnapshotWatchCacheFile[]>
}

function emptyStore(): CacheStore {
  return { version: 1, byUrl: {} }
}

function parseCacheFile(raw: unknown): SnapshotWatchCacheFile | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const o = raw as Partial<SnapshotWatchCacheFile>
  if (typeof o.fileName !== "string" || typeof o.capturedAt !== "string" || typeof o.markdown !== "string") {
    return null
  }
  if (!isSnapshotWatchCacheFileName(o.fileName)) {
    return null
  }
  return { fileName: o.fileName, capturedAt: o.capturedAt, markdown: o.markdown }
}

function parseStore(raw: unknown): CacheStore {
  if (!raw || typeof raw !== "object") {
    return emptyStore()
  }
  const o = raw as Partial<CacheStore>
  if (o.version !== 1 || !o.byUrl || typeof o.byUrl !== "object") {
    return emptyStore()
  }
  const byUrl: Record<string, SnapshotWatchCacheFile[]> = {}
  for (const [url, files] of Object.entries(o.byUrl)) {
    const normalized = normalizeSnapshotWatchUrl(url)
    if (!normalized || !Array.isArray(files)) {
      continue
    }
    const kept: SnapshotWatchCacheFile[] = []
    for (const item of files) {
      const parsed = parseCacheFile(item)
      if (parsed) {
        kept.push(parsed)
      }
    }
    byUrl[normalized] = trimSnapshotWatchCacheFiles(kept)
  }
  return { version: 1, byUrl }
}

async function loadStore(): Promise<CacheStore> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_CACHE_KEY)
  return parseStore(result[SNAPSHOT_WATCH_CACHE_KEY])
}

async function saveStore(store: CacheStore): Promise<void> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_CACHE_KEY)
  if (hasUnknownSnapshotStoreVersion(result[SNAPSHOT_WATCH_CACHE_KEY])) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOT_WATCH_CACHE_KEY)
  }
  await chrome.storage.local.set({ [SNAPSHOT_WATCH_CACHE_KEY]: store })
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

async function mirrorCacheMarkdown(fileName: string, markdown: string): Promise<void> {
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
    new TextEncoder().encode(markdown)
  )
}

async function deleteMirroredCacheFiles(fileNames: readonly string[]): Promise<void> {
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
    await storageBridgePutFile(resolved.peer, snapshotCacheRelPath(fileName), new Uint8Array())
  }
}

export async function listSnapshotWatchCacheTexts(
  urlRaw: string,
  capture: string = SNAPSHOT_CAPTURE_DEFAULT,
  rule?: SnapshotRuleStamp
): Promise<string[]> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return []
  }
  const store = await loadStore()
  const files = store.byUrl[url] ?? []
  const texts: string[] = []
  for (const file of files) {
    if (!isCurrentSnapshotWatchCacheFileName(file.fileName, url, capture)) {
      continue
    }
    if (!hasSnapshotRuleStamp(file.markdown, rule)) {
      continue
    }
    const body = snapshotWatchCacheMarkdownBody(file.markdown)
    if (body.length > 0) {
      texts.push(body)
    }
  }
  return texts
}

export async function appendSnapshotWatchCacheFile(input: {
  url: string
  capturedAt: string
  text: string
  capture?: string
  rule?: SnapshotRuleStamp
}): Promise<{ fileName: string; mirrorWriteFailed: boolean }> {
  const url = normalizeSnapshotWatchUrl(input.url)
  if (!url) {
    throw new Error("bad watch cache url")
  }
  const capture = input.capture ?? SNAPSHOT_CAPTURE_DEFAULT
  const store = await loadStore()
  const current = store.byUrl[url] ?? []
  const file: SnapshotWatchCacheFile = {
    fileName: buildSnapshotWatchCacheFileName(url, input.capturedAt, capture),
    capturedAt: input.capturedAt,
    markdown: buildSnapshotWatchCacheMarkdown({
      url,
      capturedAt: input.capturedAt,
      text: input.text,
      capture,
      rule: input.rule
    })
  }
  const others = current.filter((item) => item.fileName !== file.fileName)
  const next = trimSnapshotWatchCacheFiles([...others, file])
  const keptNames = new Set(next.map((item) => item.fileName))
  const dropped = others.filter((item) => !keptNames.has(item.fileName))
  await saveStore({
    version: 1,
    byUrl: { ...store.byUrl, [url]: next }
  })
  let mirrorWriteFailed = false
  try {
    await mirrorCacheMarkdown(file.fileName, file.markdown)
    if (dropped.length > 0) {
      await deleteMirroredCacheFiles(dropped.map((item) => item.fileName))
    }
  } catch {
    mirrorWriteFailed = true
  }
  return { fileName: file.fileName, mirrorWriteFailed }
}

export async function clearSnapshotWatchCacheFiles(urlRaw: string): Promise<void> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return
  }
  const store = await loadStore()
  const current = store.byUrl[url] ?? []
  if (store.byUrl[url] === undefined) {
    return
  }
  const byUrl = { ...store.byUrl }
  delete byUrl[url]
  await saveStore({ version: 1, byUrl })
  try {
    await deleteMirroredCacheFiles(current.map((item) => item.fileName))
  } catch {
    /* internal cache is already cleared */
  }
}
