import {
  MAX_SNAPSHOT_WATCH_ENTRIES,
  SNAPSHOT_WATCH_STORAGE_KEY
} from "../extension-storage/keys.ts"
import { isSnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import type { SnapshotWatchEntry, SnapshotWatchFragment, SnapshotWatchStore } from "./snapshot-watch-types.ts"

const MAX_FRAGMENTS = 48

function emptyStore(): SnapshotWatchStore {
  return { version: 1, entries: [] }
}

function parseFragment(raw: unknown): SnapshotWatchFragment | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const o = raw as Partial<SnapshotWatchFragment>
  if (typeof o.capturedAt !== "string" || typeof o.text !== "string" || typeof o.scrollTop !== "number") {
    return null
  }
  return { capturedAt: o.capturedAt, text: o.text, scrollTop: o.scrollTop }
}

function parseEntry(raw: unknown): SnapshotWatchEntry | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const o = raw as Partial<SnapshotWatchEntry>
  if (
    typeof o.url !== "string" ||
    typeof o.fileName !== "string" ||
    typeof o.title !== "string" ||
    typeof o.capture !== "string" ||
    !isSnapshotWatchCaptureMode(o.capture) ||
    typeof o.bodyText !== "string" ||
    typeof o.lastFullText !== "string" ||
    typeof o.lastFingerprint !== "string" ||
    typeof o.updatedAt !== "string"
  ) {
    return null
  }
  const fullConfirmCount =
    typeof o.fullConfirmCount === "number" && Number.isFinite(o.fullConfirmCount)
      ? Math.max(0, Math.floor(o.fullConfirmCount))
      : 0
  const capped = o.capped === true
  const fragments: SnapshotWatchFragment[] = []
  if (Array.isArray(o.fragments)) {
    for (const item of o.fragments) {
      const fragment = parseFragment(item)
      if (fragment) {
        fragments.push(fragment)
      }
    }
  }
  return {
    url: o.url,
    fileName: o.fileName,
    title: o.title,
    capture: o.capture === "full-document" || o.capture === "viewport-stitch" ? "body-diff" : o.capture,
    bodyText: o.bodyText,
    lastFullText: o.lastFullText,
    lastFingerprint: o.lastFingerprint,
    updatedAt: o.updatedAt,
    fragments: fragments.slice(-MAX_FRAGMENTS),
    fullConfirmCount,
    capped
  }
}

export function parseSnapshotWatchStore(raw: unknown): SnapshotWatchStore {
  if (!raw || typeof raw !== "object") {
    return emptyStore()
  }
  const o = raw as Partial<SnapshotWatchStore>
  if (o.version !== 1 || !Array.isArray(o.entries)) {
    return emptyStore()
  }
  const entries: SnapshotWatchEntry[] = []
  for (const item of o.entries) {
    const entry = parseEntry(item)
    if (entry) {
      entries.push(entry)
    }
  }
  return { version: 1, entries: entries.slice(0, MAX_SNAPSHOT_WATCH_ENTRIES) }
}

export async function loadSnapshotWatchStore(): Promise<SnapshotWatchStore> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_STORAGE_KEY)
  return parseSnapshotWatchStore(result[SNAPSHOT_WATCH_STORAGE_KEY])
}

export async function saveSnapshotWatchStore(store: SnapshotWatchStore): Promise<void> {
  await chrome.storage.local.set({
    [SNAPSHOT_WATCH_STORAGE_KEY]: {
      version: 1,
      entries: store.entries.slice(0, MAX_SNAPSHOT_WATCH_ENTRIES)
    }
  })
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
    version: 1,
    entries: [{ ...entry, fragments: entry.fragments.slice(-MAX_FRAGMENTS) }, ...without].slice(
      0,
      MAX_SNAPSHOT_WATCH_ENTRIES
    )
  }
}

export function removeSnapshotWatchEntry(store: SnapshotWatchStore, url: string): SnapshotWatchStore {
  return {
    version: 1,
    entries: store.entries.filter((entry) => entry.url !== url)
  }
}

export function snapshotWatchFileNames(store: SnapshotWatchStore): Set<string> {
  return new Set(store.entries.map((entry) => entry.fileName))
}
