import {
  MAX_SNAPSHOT_WATCH_ENTRIES,
  SNAPSHOT_WATCH_STORAGE_KEY
} from "../extension-storage/keys.ts"
import {
  hasUnknownSnapshotStoreVersion,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import { isSnapshotRuleStamp } from "./snapshot-rule-types.ts"
import {
  SNAPSHOT_CAPTURE_RULE,
  SNAPSHOT_FILE_NAME_MAX_BYTES,
  SNAPSHOT_STORE_VERSION
} from "./snapshot-spec.gen.ts"
import { isActiveSnapshotWatchEntry } from "./snapshot-watch-filename.ts"
import type { SnapshotWatchEntry, SnapshotWatchStore } from "./snapshot-watch-types.ts"

const MAX_CAPTURE_CHARS = 64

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
    typeof o.bodyText !== "string" ||
    typeof o.lastFullText !== "string" ||
    typeof o.lastFingerprint !== "string" ||
    typeof o.updatedAt !== "string"
  ) {
    return null
  }
  const entry: SnapshotWatchEntry = {
    url: o.url,
    fileName: o.fileName,
    title: o.title,
    capture: o.capture,
    bodyText: o.bodyText,
    lastFullText: o.lastFullText,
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

export async function loadSnapshotWatchStore(): Promise<SnapshotWatchStore> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_STORAGE_KEY)
  return parseSnapshotWatchStore(result[SNAPSHOT_WATCH_STORAGE_KEY])
}

export async function isSnapshotWatchStoreWritable(): Promise<boolean> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_STORAGE_KEY)
  return !hasUnknownSnapshotStoreVersion(result[SNAPSHOT_WATCH_STORAGE_KEY])
}

export async function saveSnapshotWatchStore(store: SnapshotWatchStore): Promise<void> {
  if (!(await isSnapshotWatchStoreWritable())) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOT_WATCH_STORAGE_KEY)
  }
  await chrome.storage.local.set({
    [SNAPSHOT_WATCH_STORAGE_KEY]: {
      version: SNAPSHOT_STORE_VERSION,
      entries: store.entries.slice(0, MAX_SNAPSHOT_WATCH_ENTRIES)
    }
  })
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
