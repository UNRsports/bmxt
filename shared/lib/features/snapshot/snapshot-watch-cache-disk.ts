/**
 * EN: Mirror watch fragment Markdown into `<snapshotDir>/watch-cache/<urlhash>/`.
 *     Search and snapshot reload ignore this directory.
 * JA: 監視断片を `<snapshotDir>/watch-cache/<urlhash>/` へミラーする。
 *     検索と snapshot reload はこのディレクトリを見ない。
 */

import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config.ts"
import {
  getExternalBundleHandleForSnapshots,
  resolveExternalSnapshotsDir
} from "./snapshot-external-store.ts"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config.ts"
import { resolveSnapshotDestination } from "./snapshot-destination.ts"
import { resolveVaultSnapshotsDir } from "./snapshot-vault-store.ts"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence.ts"
import { storageBridgePutFile, resolveStorageBridgePeer } from "../setting/storage-bridge-client.ts"
import { SNAPSHOTS_BUNDLE_DIR } from "./snapshot-bundle-layout.ts"
import { SNAPSHOT_WATCH_CACHE_DIR } from "./snapshot-watch-cache-path.ts"

async function verifyReadWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  if ((await handle.queryPermission({ mode: "readwrite" })) === "granted") {
    return true
  }
  if ((await handle.requestPermission({ mode: "readwrite" })) === "granted") {
    return true
  }
  return false
}

async function writeNestedFile(
  root: FileSystemDirectoryHandle,
  parts: readonly string[],
  text: string
): Promise<void> {
  if (parts.length === 0) {
    throw new Error("watch cache path is empty")
  }
  let dir = root
  for (let i = 0; i < parts.length - 1; i += 1) {
    const name = parts[i]
    if (!name) {
      throw new Error("watch cache path segment is empty")
    }
    dir = await dir.getDirectoryHandle(name, { create: true })
  }
  const fileName = parts[parts.length - 1]
  if (!fileName) {
    throw new Error("watch cache file name is empty")
  }
  const fileHandle = await dir.getFileHandle(fileName, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(text)
  await writable.close()
}

async function removeNestedFile(root: FileSystemDirectoryHandle, parts: readonly string[]): Promise<void> {
  if (parts.length === 0) {
    return
  }
  let dir = root
  for (let i = 0; i < parts.length - 1; i += 1) {
    const name = parts[i]
    if (!name) {
      return
    }
    try {
      dir = await dir.getDirectoryHandle(name)
    } catch {
      return
    }
  }
  const fileName = parts[parts.length - 1]
  if (!fileName) {
    return
  }
  try {
    await dir.removeEntry(fileName)
  } catch {
    /* already gone */
  }
}

async function resolvedDiskSnapshotsDir(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "vault") {
    const vaultRoot = await getSnapshotVaultDirectoryHandle()
    if (!vaultRoot) {
      return null
    }
    if (!(await verifyReadWritePermission(vaultRoot))) {
      return null
    }
    return resolveVaultSnapshotsDir(vaultRoot, create)
  }
  if (dest === "external") {
    const bundle = await getExternalBundleHandleForSnapshots()
    if (!bundle) {
      return null
    }
    if (!(await verifyReadWritePermission(bundle))) {
      return null
    }
    return resolveExternalSnapshotsDir(bundle, create)
  }
  return null
}

function cacheParts(relPath: string): string[] {
  return relPath.split("/").filter((part) => part.length > 0)
}

export async function mirrorSnapshotWatchCacheFile(relPath: string, markdown: string): Promise<void> {
  if (!relPath.startsWith(`${SNAPSHOT_WATCH_CACHE_DIR}/`)) {
    return
  }
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return
  }
  if (dest === "bridge") {
    const resolved = await resolveStorageBridgePeer()
    if (resolved.ok === false) {
      throw new Error(resolved.message)
    }
    await storageBridgePutFile(
      resolved.peer,
      `${SNAPSHOTS_BUNDLE_DIR}/${relPath}`,
      new TextEncoder().encode(markdown)
    )
    return
  }
  const snapshotsDir = await resolvedDiskSnapshotsDir(true)
  if (!snapshotsDir) {
    throw new Error("snapshot disk destination is unavailable")
  }
  await writeNestedFile(snapshotsDir, cacheParts(relPath), markdown)
}

export async function deleteSnapshotWatchCacheFile(relPath: string): Promise<void> {
  if (!relPath.startsWith(`${SNAPSHOT_WATCH_CACHE_DIR}/`)) {
    return
  }
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return
  }
  if (dest === "bridge") {
    const resolved = await resolveStorageBridgePeer()
    if (resolved.ok === false) {
      return
    }
    await storageBridgePutFile(resolved.peer, `${SNAPSHOTS_BUNDLE_DIR}/${relPath}`, new Uint8Array())
    return
  }
  const snapshotsDir = await resolvedDiskSnapshotsDir(false)
  if (!snapshotsDir) {
    return
  }
  await removeNestedFile(snapshotsDir, cacheParts(relPath))
}
