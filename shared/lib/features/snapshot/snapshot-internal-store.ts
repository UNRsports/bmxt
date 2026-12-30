import { clipUtf8, exceedsUtf8Bytes, utf8ByteLength } from "../format/utf8-text.ts"
import {
  MAX_INTERNAL_SNAPSHOT_FILES,
  MAX_SNAPSHOT_BODY_BYTES,
  SNAPSHOTS_STORAGE_KEY
} from "../extension-storage/keys.ts"
import type { SnapshotsInternalStore, SnapshotEntryMeta } from "./snapshot-types"
import {
  isListedSnapshotFileName,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import {
  isSnapshotDbWritable,
  snapshotDb,
  withSnapshotDbLock,
  type SnapshotDbBackend,
  type SnapshotDbWrite
} from "./snapshot-db.ts"
import { isLegacySnapshotKeyKnown, migrateLegacySnapshotKey } from "./snapshot-legacy-migration.ts"
import { isWritableSnapshot } from "./snapshot-markdown.ts"
import { loadSnapshotWatchStore, snapshotWatchFileNames } from "./snapshot-watch-store.ts"

/** EN: Listing record of one internal snapshot. The body is stored apart. */
export type InternalSnapshotRecord = SnapshotEntryMeta & {
  bytes: number
  writable: boolean
}

function emptyStore(): SnapshotsInternalStore {
  return { version: 1, entries: [], files: {} }
}

function parseMeta(raw: unknown): SnapshotEntryMeta | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const e = raw as Partial<SnapshotEntryMeta>
  if (
    typeof e.id === "string" &&
    typeof e.fileName === "string" &&
    isListedSnapshotFileName(e.fileName) &&
    typeof e.title === "string" &&
    typeof e.url === "string" &&
    typeof e.savedAt === "string"
  ) {
    return {
      id: e.id,
      fileName: e.fileName,
      title: e.title,
      url: e.url,
      savedAt: e.savedAt
    }
  }
  return null
}

function parseSnapshotRecord(raw: unknown): InternalSnapshotRecord | null {
  const meta = parseMeta(raw)
  if (meta === null) {
    return null
  }
  const o = raw as Partial<InternalSnapshotRecord>
  return {
    ...meta,
    bytes: typeof o.bytes === "number" ? o.bytes : 0,
    writable: o.writable !== false
  }
}

export function snapshotMetaOf(record: InternalSnapshotRecord): SnapshotEntryMeta {
  return {
    id: record.id,
    fileName: record.fileName,
    title: record.title,
    url: record.url,
    savedAt: record.savedAt
  }
}

function parseLegacyStore(raw: unknown): SnapshotsInternalStore {
  if (!raw || typeof raw !== "object") {
    return emptyStore()
  }
  const o = raw as Partial<SnapshotsInternalStore>
  if (o.version !== 1) {
    return emptyStore()
  }
  const entries: SnapshotEntryMeta[] = []
  if (Array.isArray(o.entries)) {
    for (const item of o.entries) {
      const meta = parseMeta(item)
      if (meta !== null) {
        entries.push(meta)
      }
    }
  }
  const files: Record<string, string> = {}
  if (o.files && typeof o.files === "object") {
    for (const [name, content] of Object.entries(o.files)) {
      if (typeof name === "string" && typeof content === "string" && isListedSnapshotFileName(name)) {
        files[name] = content
      }
    }
  }
  return { version: 1, entries, files }
}

export function snapshotRecordWrites(meta: SnapshotEntryMeta, markdown: string): SnapshotDbWrite[] {
  const record: InternalSnapshotRecord = {
    ...meta,
    bytes: utf8ByteLength(markdown),
    writable: isWritableSnapshot(markdown)
  }
  return [
    { kind: "put", store: "snapshot_meta", key: meta.fileName, value: record },
    { kind: "put", store: "snapshot_body", key: meta.fileName, value: markdown }
  ]
}

function deleteWrites(fileName: string): SnapshotDbWrite[] {
  return [
    { kind: "delete", store: "snapshot_meta", key: fileName },
    { kind: "delete", store: "snapshot_body", key: fileName }
  ]
}

async function moveLegacyStore(db: SnapshotDbBackend, raw: unknown): Promise<void> {
  const legacy = parseLegacyStore(raw)
  for (const doc of listInternalSnapshotDocuments(legacy)) {
    const fileName = doc.meta.fileName
    if ((await db.get("snapshot_meta", fileName)) !== undefined) {
      continue
    }
    await db.write(snapshotRecordWrites(doc.meta, doc.markdown))
    if ((await db.get("snapshot_body", fileName)) !== doc.markdown) {
      throw new Error(`snapshot migration could not be verified: ${fileName}`)
    }
  }
}

/** EN: False when the internal store is of an unknown version. */
export async function ensureSnapshotStoreMigrated(): Promise<boolean> {
  if (!(await isSnapshotDbWritable())) {
    return false
  }
  return await migrateLegacySnapshotKey(SNAPSHOTS_STORAGE_KEY, moveLegacyStore)
}

async function writableDb(): Promise<SnapshotDbBackend> {
  if (!(await ensureSnapshotStoreMigrated())) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOTS_STORAGE_KEY)
  }
  return await snapshotDb()
}

async function readRecords(db: SnapshotDbBackend): Promise<InternalSnapshotRecord[]> {
  const records: InternalSnapshotRecord[] = []
  for (const raw of await db.all("snapshot_meta")) {
    const record = parseSnapshotRecord(raw)
    if (record !== null) {
      records.push(record)
    }
  }
  records.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  return records
}

/** EN: Metadata of every internal snapshot, newest first. Reads no bodies. */
export async function listInternalSnapshotRecords(): Promise<InternalSnapshotRecord[]> {
  if (!(await ensureSnapshotStoreMigrated())) {
    return []
  }
  return await readRecords(await snapshotDb())
}

export async function readInternalSnapshotRecord(fileName: string): Promise<InternalSnapshotRecord | null> {
  if (!isListedSnapshotFileName(fileName) || !(await ensureSnapshotStoreMigrated())) {
    return null
  }
  const db = await snapshotDb()
  return parseSnapshotRecord(await db.get("snapshot_meta", fileName))
}

export async function readInternalSnapshotBody(fileName: string): Promise<string | null> {
  if (!isListedSnapshotFileName(fileName) || !(await ensureSnapshotStoreMigrated())) {
    return null
  }
  const db = await snapshotDb()
  const body = await db.get("snapshot_body", fileName)
  return typeof body === "string" ? body : null
}

export async function isSnapshotsInternalStoreWritable(): Promise<boolean> {
  if (!(await isLegacySnapshotKeyKnown(SNAPSHOTS_STORAGE_KEY))) {
    return false
  }
  return await isSnapshotDbWritable()
}

export async function loadProtectedSnapshotFileNames(): Promise<Set<string>> {
  return snapshotWatchFileNames(await loadSnapshotWatchStore())
}

export async function clearSnapshotsInternalStore(): Promise<void> {
  const db = await writableDb()
  await withSnapshotDbLock(() =>
    db.write([
      { kind: "clear", store: "snapshot_meta" },
      { kind: "clear", store: "snapshot_body" }
    ])
  )
}

export function truncateSnapshotBody(body: string): string {
  if (!exceedsUtf8Bytes(body, MAX_SNAPSHOT_BODY_BYTES)) {
    return body
  }
  return `${clipUtf8(body, MAX_SNAPSHOT_BODY_BYTES)}\n\n…(truncated)`
}

/** EN: Entries kept under the file cap: protected ones and then the newest. */
export function trimInternalEntriesToCap<T extends SnapshotEntryMeta>(
  entries: readonly T[],
  protectedNames: ReadonlySet<string> = new Set()
): T[] {
  if (entries.length <= MAX_INTERNAL_SNAPSHOT_FILES) {
    return [...entries]
  }
  const pinned = entries.filter((entry) => protectedNames.has(entry.fileName))
  const rest = entries.filter((entry) => !protectedNames.has(entry.fileName))
  const sorted = [...rest].sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  const room = Math.max(0, MAX_INTERNAL_SNAPSHOT_FILES - pinned.length)
  return [...pinned, ...sorted.slice(0, room)]
}

export function trimInternalStoreToCap(
  store: SnapshotsInternalStore,
  protectedNames: ReadonlySet<string> = new Set()
): SnapshotsInternalStore {
  if (store.entries.length <= MAX_INTERNAL_SNAPSHOT_FILES) {
    return store
  }
  const kept = trimInternalEntriesToCap(store.entries, protectedNames)
  const files: Record<string, string> = {}
  for (const entry of kept) {
    const content = store.files[entry.fileName]
    if (typeof content === "string") {
      files[entry.fileName] = content
    }
  }
  return { version: 1, entries: kept, files }
}

export async function writeSnapshotToInternalStore(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta,
  options?: { protect?: boolean }
): Promise<void> {
  const db = await writableDb()
  const protectedNames = await loadProtectedSnapshotFileNames()
  if (options?.protect === true) {
    protectedNames.add(fileName)
  }
  const writes = snapshotRecordWrites({ ...meta, fileName }, markdown)
  await withSnapshotDbLock(async () => {
    const records = await readRecords(db)
    const others = records.filter((record) => record.fileName !== fileName).map(snapshotMetaOf)
    const entries = [{ ...meta, fileName }, ...others]
    const kept = new Set(trimInternalEntriesToCap(entries, protectedNames).map((entry) => entry.fileName))
    const changes: SnapshotDbWrite[] = kept.has(fileName) ? [...writes] : deleteWrites(fileName)
    for (const other of others) {
      if (!kept.has(other.fileName)) {
        changes.push(...deleteWrites(other.fileName))
      }
    }
    await db.write(changes)
  })
}

export function listInternalSnapshotDocuments(
  store: SnapshotsInternalStore
): Array<{ meta: SnapshotEntryMeta; markdown: string; path: string }> {
  const out: Array<{ meta: SnapshotEntryMeta; markdown: string; path: string }> = []
  for (const meta of store.entries) {
    if (!isListedSnapshotFileName(meta.fileName)) {
      continue
    }
    const markdown = store.files[meta.fileName]
    if (typeof markdown !== "string") {
      continue
    }
    out.push({ meta, markdown, path: meta.fileName })
  }
  return out
}

export function internalSnapshotFileNames(store: SnapshotsInternalStore): Set<string> {
  return new Set(store.entries.map((e) => e.fileName))
}
