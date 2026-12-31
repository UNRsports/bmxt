import { snapshotWatchFingerprintDigest } from "./snapshot-watch-scroll.ts"
import {
  MAX_SNAPSHOT_WATCH_ENTRIES,
  SNAPSHOT_WATCH_REVISION_KEY,
  SNAPSHOT_WATCH_STORAGE_KEY
} from "../extension-storage/keys.ts"
import {
  isListedSnapshotFileName,
  snapshotIdForFileName,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import { isSnapshotDbWritable, snapshotDb, withSnapshotDbLock, type SnapshotDbBackend } from "./snapshot-db.ts"
import { isLegacySnapshotKeyKnown, migrateLegacySnapshotKey } from "./snapshot-legacy-migration.ts"
import { isSnapshotRuleStamp } from "./snapshot-rule-types.ts"
import {
  SNAPSHOT_CAPTURE_RULE,
  SNAPSHOT_FILE_NAME_MAX_BYTES,
  SNAPSHOT_STORE_VERSION
} from "./snapshot-spec.gen.ts"
import { isActiveSnapshotWatchEntry, isSnapshotWatchCacheFileName } from "./snapshot-watch-filename.ts"
import { buildSnapshotWatchMarkdown } from "./snapshot-watch-markdown.ts"
import type { SnapshotWatchEntry, SnapshotWatchStore } from "./snapshot-watch-types.ts"
import { ensureSnapshotStoreMigrated, snapshotRecordWrites } from "./snapshot-internal-store.ts"

const MAX_CAPTURE_CHARS = 64
const WATCH_KEY = "entries"

function emptyStore(): SnapshotWatchStore {
  return { version: SNAPSHOT_STORE_VERSION, entries: [] }
}

function parseEntry(raw: unknown): SnapshotWatchEntry | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const o = raw as Partial<SnapshotWatchEntry>
  if (
    typeof o.url !== "string" ||
    typeof o.fileName !== "string" ||
    o.fileName.length > SNAPSHOT_FILE_NAME_MAX_BYTES ||
    typeof o.title !== "string" ||
    typeof o.capture !== "string" ||
    o.capture.length === 0 ||
    o.capture.length > MAX_CAPTURE_CHARS ||
    typeof o.lastFingerprint !== "string" ||
    typeof o.updatedAt !== "string"
  ) {
    return null
  }
  const cacheName = o.lastCacheFileName
  const entry: SnapshotWatchEntry = {
    url: o.url,
    fileName: o.fileName,
    title: o.title,
    capture: o.capture,
    lastCacheFileName:
      typeof cacheName === "string" && isSnapshotWatchCacheFileName(cacheName) ? cacheName : "",
    lastFingerprint: o.lastFingerprint,
    updatedAt: o.updatedAt,
    capped: o.capped === true
  }
  if (o.capture === SNAPSHOT_CAPTURE_RULE && isSnapshotRuleStamp(o.rule)) {
    entry.rule = { id: o.rule.id, hash: o.rule.hash }
    entry.ruleMissing = o.ruleMissing === true
  }
  return entry
}

export function parseSnapshotWatchStore(raw: unknown): SnapshotWatchStore {
  if (!raw || typeof raw !== "object") {
    return emptyStore()
  }
  const o = raw as Partial<SnapshotWatchStore>
  if (o.version !== SNAPSHOT_STORE_VERSION || !Array.isArray(o.entries)) {
    return emptyStore()
  }
  const entries: SnapshotWatchEntry[] = []
  for (const item of o.entries) {
    const entry = parseEntry(item)
    if (entry) {
      entries.push(entry)
    }
  }
  return { version: SNAPSHOT_STORE_VERSION, entries: entries.slice(0, MAX_SNAPSHOT_WATCH_ENTRIES) }
}

/** EN: Keep the text of an old registration whose merged file is missing. */
async function keepLegacyWatchBody(db: SnapshotDbBackend, entry: SnapshotWatchEntry, raw: unknown): Promise<void> {
  const bodyText = (raw as { bodyText?: unknown }).bodyText
  if (typeof bodyText !== "string" || bodyText.length === 0 || !isListedSnapshotFileName(entry.fileName)) {
    return
  }
  if ((await db.get("snapshot_body", entry.fileName)) !== undefined) {
    return
  }
  const markdown = buildSnapshotWatchMarkdown({
    title: entry.title,
    url: entry.url,
    savedAt: entry.updatedAt,
    bodyText,
    capture: entry.capture,
    rule: entry.rule
  })
  if (!(await ensureSnapshotStoreMigrated())) {
    return
  }
  await db.write(
    snapshotRecordWrites(
      {
        id: snapshotIdForFileName(entry.fileName),
        fileName: entry.fileName,
        title: entry.title.trim() || "(no title)",
        url: entry.url,
        savedAt: entry.updatedAt
      },
      markdown
    )
  )
}

async function moveLegacyWatchStore(db: SnapshotDbBackend, raw: unknown): Promise<void> {
  const legacy = parseSnapshotWatchStore(raw)
  const rawEntries = (raw as { entries?: unknown[] }).entries ?? []
  for (const item of rawEntries) {
    const entry = parseEntry(item)
    if (entry !== null) {
      await keepLegacyWatchBody(db, entry, item)
    }
  }
  const current = parseSnapshotWatchStore(await db.get("watch", WATCH_KEY))
  const entries = [...current.entries]
  for (const entry of legacy.entries) {
    if (!entries.some((item) => item.url === entry.url)) {
      const lastFingerprint = await snapshotWatchFingerprintDigest(entry.lastFingerprint)
      entries.push({ ...entry, lastFingerprint })
    }
  }
  const next: SnapshotWatchStore = {
    version: SNAPSHOT_STORE_VERSION,
    entries: entries.slice(0, MAX_SNAPSHOT_WATCH_ENTRIES)
  }
  await db.write([{ kind: "put", store: "watch", key: WATCH_KEY, value: next }])
  const copied = parseSnapshotWatchStore(await db.get("watch", WATCH_KEY))
  if (copied.entries.length !== next.entries.length) {
    throw new Error("snapshot watch migration could not be verified")
  }
}

async function ready(): Promise<boolean> {
  if (!(await isSnapshotDbWritable())) {
    return false
  }
  await ensureSnapshotStoreMigrated()
  return await migrateLegacySnapshotKey(SNAPSHOT_WATCH_STORAGE_KEY, moveLegacyWatchStore)
}

export async function loadSnapshotWatchStore(): Promise<SnapshotWatchStore> {
  if (!(await ready())) {
    return emptyStore()
  }
  const db = await snapshotDb()
  return parseSnapshotWatchStore(await db.get("watch", WATCH_KEY))
}

export async function isSnapshotWatchStoreWritable(): Promise<boolean> {
  if (!(await isLegacySnapshotKeyKnown(SNAPSHOT_WATCH_STORAGE_KEY))) {
    return false
  }
  return await isSnapshotDbWritable()
}

export async function saveSnapshotWatchStore(store: SnapshotWatchStore): Promise<void> {
  if (!(await ready())) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOT_WATCH_STORAGE_KEY)
  }
  const db = await snapshotDb()
  const next: SnapshotWatchStore = {
    version: SNAPSHOT_STORE_VERSION,
    entries: store.entries.slice(0, MAX_SNAPSHOT_WATCH_ENTRIES)
  }
  await withSnapshotDbLock(() => db.write([{ kind: "put", store: "watch", key: WATCH_KEY, value: next }]))
  // EN: IndexedDB has no change event; this small key tells open pages to reload.
  await chrome.storage.local.set({ [SNAPSHOT_WATCH_REVISION_KEY]: Date.now() })
}

export function isSnapshotWatchEntryActive(entry: SnapshotWatchEntry): boolean {
  if (entry.capture === SNAPSHOT_CAPTURE_RULE && !entry.rule) {
    return false
  }
  return isActiveSnapshotWatchEntry(entry.capture, entry.fileName, entry.url)
}

export function findSnapshotWatchEntry(
  store: SnapshotWatchStore,
  url: string
): SnapshotWatchEntry | undefined {
  return store.entries.find((entry) => entry.url === url)
}

export function upsertSnapshotWatchEntry(
  store: SnapshotWatchStore,
  entry: SnapshotWatchEntry
): SnapshotWatchStore {
  const without = store.entries.filter((item) => item.url !== entry.url)
  return {
    version: SNAPSHOT_STORE_VERSION,
    entries: [entry, ...without].slice(0, MAX_SNAPSHOT_WATCH_ENTRIES)
  }
}

export function removeSnapshotWatchEntry(store: SnapshotWatchStore, url: string): SnapshotWatchStore {
  return {
    version: SNAPSHOT_STORE_VERSION,
    entries: store.entries.filter((entry) => entry.url !== url)
  }
}

/** EN: Files of running watches are kept out of the internal store eviction. */
export function snapshotWatchFileNames(store: SnapshotWatchStore): Set<string> {
  const names = new Set<string>()
  for (const entry of store.entries) {
    if (isSnapshotWatchEntryActive(entry)) {
      names.add(entry.fileName)
    }
  }
  return names
}

/** EN: File names of running watches; the internal store keeps these out of eviction. */
export async function loadProtectedSnapshotFileNames(): Promise<Set<string>> {
  return snapshotWatchFileNames(await loadSnapshotWatchStore())
}
