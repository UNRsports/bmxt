import type { TransferScope } from "../file-transfer/transfer-scope.ts"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config.ts"
import {
  resolveStorageBridgePeer,
  storageBridgeGetFile,
  storageBridgeListFiles,
  storageBridgePutFile,
  type StorageBridgePeer
} from "../setting/storage-bridge-client.ts"
import { resolveSnapshotDestination } from "./snapshot-destination.ts"
import { getExternalBundleHandleForSnapshots, resolveExternalSnapshotsDir } from "./snapshot-external-store.ts"
import type { SnapshotRuleItem } from "./snapshot-rule-core.ts"
import { listSnapshotRules, overlaySnapshotRules } from "./snapshot-rule-store.ts"
import {
  SNAPSHOT_DIR,
  SNAPSHOT_RULE_FILE_MAX_BYTES,
  SNAPSHOT_RULE_MAX_ENTRIES,
  SNAPSHOT_RULE_VERSION,
  SNAPSHOT_RULES_DIR
} from "./snapshot-spec.gen.ts"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config.ts"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence.ts"
import { resolveVaultSnapshotsDir } from "./snapshot-vault-store.ts"

const RULES_PREFIX = `${SNAPSHOT_DIR}/${SNAPSHOT_RULES_DIR}/`
const RULE_FILE_RE = /^[a-z0-9-]{1,64}\.json$/

type IterableDirectory = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>
}

function parseRuleText(text: string): unknown | null {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function isUnknownRuleVersion(text: string | null): boolean {
  if (text === null) {
    return false
  }
  const parsed = parseRuleText(text)
  if (!parsed || typeof parsed !== "object") {
    return false
  }
  const version = (parsed as { version?: unknown }).version
  return typeof version === "number" && version !== SNAPSHOT_RULE_VERSION
}

async function readText(dir: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  try {
    const file = await (await dir.getFileHandle(name)).getFile()
    if (file.size > SNAPSHOT_RULE_FILE_MAX_BYTES) {
      return null
    }
    return await file.text()
  } catch {
    return null
  }
}

async function writeToDir(snapshotsDir: FileSystemDirectoryHandle, item: SnapshotRuleItem): Promise<void> {
  const rulesDir = await snapshotsDir.getDirectoryHandle(SNAPSHOT_RULES_DIR, { create: true })
  if (isUnknownRuleVersion(await readText(rulesDir, item.fileName))) {
    throw new Error(`snapshot rule has an unknown version: ${item.fileName}`)
  }
  const handle = await rulesDir.getFileHandle(item.fileName, { create: true })
  const writable = await handle.createWritable()
  await writable.write(item.text)
  await writable.close()
}

async function readBridgeText(
  peer: StorageBridgePeer,
  fileName: string,
  scope: TransferScope | undefined
): Promise<string | null> {
  const bytes = await storageBridgeGetFile(peer, `${RULES_PREFIX}${fileName}`, scope)
  return bytes === null ? null : new TextDecoder().decode(bytes)
}

async function writeToBridge(
  peer: StorageBridgePeer,
  item: SnapshotRuleItem,
  scope: TransferScope | undefined
): Promise<void> {
  try {
    await storageBridgePutFile(peer, `${RULES_PREFIX}${item.fileName}`, new TextEncoder().encode(item.text), {
      scope
    })
  } catch (error) {
    if (error instanceof Error && error.message === "unknown_rule_version") {
      throw new Error(`snapshot rule has an unknown version: ${item.fileName}`)
    }
    throw error
  }
}

async function bridgePeer(): Promise<StorageBridgePeer> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  return resolved.peer
}

type Target =
  | { kind: "internal" }
  | { kind: "dir"; snapshotsDir: FileSystemDirectoryHandle }
  | { kind: "bridge"; peer: StorageBridgePeer }

async function resolveTarget(create: boolean): Promise<Target | null> {
  const dest = resolveSnapshotDestination(
    await loadSnapshotStorageConfig(),
    await loadUiSettingsStorageConfig()
  )
  if (dest === "internal") {
    return { kind: "internal" }
  }
  if (dest === "vault" || dest === "external") {
    const root =
      dest === "vault"
        ? await getSnapshotVaultDirectoryHandle()
        : await getExternalBundleHandleForSnapshots()
    if (!root) {
      throw new Error("snapshot directory handle missing")
    }
    try {
      const snapshotsDir =
        dest === "vault"
          ? await resolveVaultSnapshotsDir(root, create)
          : await resolveExternalSnapshotsDir(root, create)
      return { kind: "dir", snapshotsDir }
    } catch (e) {
      if (create) {
        throw e
      }
      return null
    }
  }
  return { kind: "bridge", peer: await bridgePeer() }
}

/** EN: Returns false when the disk copy could not be written. */
export async function mirrorSnapshotRule(item: SnapshotRuleItem, scope?: TransferScope): Promise<boolean> {
  try {
    const target = await resolveTarget(true)
    if (target?.kind === "dir") {
      await writeToDir(target.snapshotsDir, item)
    } else if (target?.kind === "bridge") {
      await writeToBridge(target.peer, item, scope)
    }
    return true
  } catch {
    return false
  }
}

export async function removeMirroredSnapshotRule(item: SnapshotRuleItem, scope?: TransferScope): Promise<boolean> {
  try {
    const target = await resolveTarget(false)
    if (target?.kind === "dir") {
      const rulesDir = await target.snapshotsDir
        .getDirectoryHandle(SNAPSHOT_RULES_DIR, { create: false })
        .catch(() => null)
      if (rulesDir && (await readText(rulesDir, item.fileName)) !== null) {
        await rulesDir.removeEntry(item.fileName)
      }
    } else if (target?.kind === "bridge") {
      await storageBridgePutFile(target.peer, `${RULES_PREFIX}${item.fileName}`, new Uint8Array(), { scope })
    }
    return true
  } catch {
    return false
  }
}

export async function mirrorAllSnapshotRulesToDir(snapshotsDir: FileSystemDirectoryHandle): Promise<void> {
  for (const item of await listSnapshotRules()) {
    await writeToDir(snapshotsDir, item)
  }
}

export async function mirrorAllSnapshotRulesToBridge(scope?: TransferScope): Promise<void> {
  const items = await listSnapshotRules()
  if (items.length === 0) {
    return
  }
  const peer = await bridgePeer()
  for (const item of items) {
    await writeToBridge(peer, item, scope)
  }
}

function acceptRule(fileName: string, text: string | null): unknown | null {
  if (text === null || !RULE_FILE_RE.test(fileName)) {
    return null
  }
  const parsed = parseRuleText(text)
  if (!parsed || typeof parsed !== "object") {
    return null
  }
  return `${(parsed as { id?: unknown }).id}.json` === fileName ? parsed : null
}

async function readMirroredRules(scope: TransferScope | undefined): Promise<unknown[]> {
  const target = await resolveTarget(false)
  const out: unknown[] = []
  if (target?.kind === "dir") {
    const rulesDir = await target.snapshotsDir
      .getDirectoryHandle(SNAPSHOT_RULES_DIR, { create: false })
      .catch(() => null)
    if (!rulesDir) {
      return out
    }
    for await (const handle of (rulesDir as IterableDirectory).values()) {
      if (out.length >= SNAPSHOT_RULE_MAX_ENTRIES) {
        break
      }
      if (handle.kind !== "file" || !RULE_FILE_RE.test(handle.name)) {
        continue
      }
      const rule = acceptRule(handle.name, await readText(rulesDir, handle.name))
      if (rule !== null) {
        out.push(rule)
      }
    }
  } else if (target?.kind === "bridge") {
    for (const rel of await storageBridgeListFiles(target.peer, scope)) {
      if (out.length >= SNAPSHOT_RULE_MAX_ENTRIES) {
        break
      }
      if (!rel.startsWith(RULES_PREFIX)) {
        continue
      }
      const fileName = rel.slice(RULES_PREFIX.length)
      if (!RULE_FILE_RE.test(fileName)) {
        continue
      }
      const rule = acceptRule(fileName, await readBridgeText(target.peer, fileName, scope))
      if (rule !== null) {
        out.push(rule)
      }
    }
  }
  return out
}

/** EN: Read disk rules back into the internal store. Returns ids whose content changed. */
export async function reloadMirroredSnapshotRules(scope?: TransferScope): Promise<string[]> {
  return overlaySnapshotRules(await readMirroredRules(scope))
}
