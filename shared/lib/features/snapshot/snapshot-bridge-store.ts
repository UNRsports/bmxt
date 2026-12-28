import { SNAPSHOTS_BUNDLE_DIR, SNAPSHOTS_INDEX_JSON_NAME, isListedSnapshotFileName } from "./snapshot-bundle-layout.ts"
import type { SnapshotEntryMeta, SnapshotsIndexJson } from "./snapshot-types"
import {
  resolveStorageBridgePeer,
  storageBridgeGetFile,
  storageBridgeListFiles,
  storageBridgePutFile
} from "../setting/storage-bridge-client.ts"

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

async function loadBridgeIndex(): Promise<SnapshotsIndexJson> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  const bytes = await storageBridgeGetFile(resolved.peer, indexRelPath())
  if (bytes === null) {
    return { version: 1, entries: [] }
  }
  try {
    return parseIndexJson(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    return { version: 1, entries: [] }
  }
}

export async function mirrorSnapshotToBridge(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta
): Promise<void> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  await storageBridgePutFile(resolved.peer, snapshotRelPath(fileName), encodeUtf8(markdown))
  const index = await loadBridgeIndex()
  const withoutDup = index.entries.filter((e) => e.fileName !== fileName)
  const entries = [meta, ...withoutDup]
  await storageBridgePutFile(
    resolved.peer,
    indexRelPath(),
    encodeUtf8(`${JSON.stringify({ version: 1, entries }, null, 2)}\n`)
  )
}

export async function mirrorAllSnapshotsToBridge(
  docs: Array<{ fileName: string; markdown: string; meta: SnapshotEntryMeta }>
): Promise<number> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  const entries: SnapshotEntryMeta[] = []
  for (const doc of docs) {
    await storageBridgePutFile(
      resolved.peer,
      snapshotRelPath(doc.fileName),
      encodeUtf8(doc.markdown)
    )
    entries.push(doc.meta)
  }
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  await storageBridgePutFile(
    resolved.peer,
    indexRelPath(),
    encodeUtf8(`${JSON.stringify({ version: 1, entries }, null, 2)}\n`)
  )
  return docs.length
}

export async function listBridgeSnapshotDocuments(): Promise<
  Array<{ meta: SnapshotEntryMeta; markdown: string; path: string }>
> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  const files = await storageBridgeListFiles(resolved.peer)
  const indexBytes = await storageBridgeGetFile(resolved.peer, indexRelPath())
  let index: SnapshotsIndexJson = { version: 1, entries: [] }
  if (indexBytes !== null) {
    try {
      index = parseIndexJson(JSON.parse(new TextDecoder().decode(indexBytes)))
    } catch {
      index = { version: 1, entries: [] }
    }
  }
  const out: Array<{ meta: SnapshotEntryMeta; markdown: string; path: string }> = []
  for (const meta of index.entries) {
    if (!isListedSnapshotFileName(meta.fileName)) {
      continue
    }
    const rel = snapshotRelPath(meta.fileName)
    if (!files.includes(rel)) {
      continue
    }
    const bytes = await storageBridgeGetFile(resolved.peer, rel)
    if (bytes === null) {
      continue
    }
    out.push({
      meta,
      markdown: new TextDecoder().decode(bytes),
      path: rel
    })
  }
  return out
}
