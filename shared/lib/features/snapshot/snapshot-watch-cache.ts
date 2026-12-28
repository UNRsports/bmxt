import {
  MAX_SNAPSHOT_WATCH_CACHE_FILES,
  SNAPSHOT_WATCH_CACHE_KEY
} from "../extension-storage/keys.ts"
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
  snapshotCacheRelPath
} from "./snapshot-bundle-layout.ts"
import {
  buildSnapshotWatchCacheFileName,
  isSnapshotWatchCacheFileName
} from "./snapshot-watch-filename.ts"
import {
  buildSnapshotWatchCacheMarkdown,
  snapshotWatchCacheMarkdownBody
} from "./snapshot-watch-markdown.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

export type SnapshotWatchCacheFile = {
  fileName: string
  capturedAt: string
  markdown: string
}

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
    byUrl[normalized] = kept.slice(-MAX_SNAPSHOT_WATCH_CACHE_FILES)
  }
  return { version: 1, byUrl }
}

async function loadStore(): Promise<CacheStore> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_CACHE_KEY)
  return parseStore(result[SNAPSHOT_WATCH_CACHE_KEY])
}

async function saveStore(store: CacheStore): Promise<void> {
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

export async function latestSnapshotWatchCacheText(urlRaw: string): Promise<string | null> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return null
  }
  const store = await loadStore()
  const files = store.byUrl[url] ?? []
  const last = files[files.length - 1]
  if (!last) {
    return null
  }
  return snapshotWatchCacheMarkdownBody(last.markdown)
}

export async function listSnapshotWatchCacheTexts(urlRaw: string): Promise<string[]> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return []
  }
  const store = await loadStore()
  const files = store.byUrl[url] ?? []
  const texts: string[] = []
  for (const file of files) {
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
}): Promise<{ fileName: string; mirrorWriteFailed: boolean }> {
  const url = normalizeSnapshotWatchUrl(input.url)
  if (!url) {
    throw new Error("bad watch cache url")
  }
  const store = await loadStore()
  const current = store.byUrl[url] ?? []
  const file: SnapshotWatchCacheFile = {
    fileName: buildSnapshotWatchCacheFileName(url, input.capturedAt),
    capturedAt: input.capturedAt,
    markdown: buildSnapshotWatchCacheMarkdown({
      url,
      capturedAt: input.capturedAt,
      text: input.text
    })
  }
  const dropped = current.length >= MAX_SNAPSHOT_WATCH_CACHE_FILES ? current.slice(0, current.length - MAX_SNAPSHOT_WATCH_CACHE_FILES + 1) : []
  const next = [...current.filter((item) => item.fileName !== file.fileName), file].slice(
    -MAX_SNAPSHOT_WATCH_CACHE_FILES
  )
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
