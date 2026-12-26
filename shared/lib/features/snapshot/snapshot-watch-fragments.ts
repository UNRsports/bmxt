import { MAX_SNAPSHOT_WATCH_FRAGMENTS, SNAPSHOT_WATCH_FRAGMENTS_KEY } from "../extension-storage/keys.ts"
import { snapshotWatchUrlHash } from "./snapshot-watch-filename.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

export type SnapshotWatchFragmentFile = {
  fileName: string
  capturedAt: string
  markdown: string
}

type FragmentStore = {
  version: 1
  byUrl: Record<string, SnapshotWatchFragmentFile[]>
}

function emptyStore(): FragmentStore {
  return { version: 1, byUrl: {} }
}

export function buildSnapshotWatchFragmentFileName(url: string, capturedAt: string): string {
  const stamp = capturedAt.replace(/[^0-9]/g, "").slice(0, 17)
  return `watchfrag-${snapshotWatchUrlHash(url)}-${stamp}.md`
}

export function isSnapshotWatchFragmentFileName(fileName: string): boolean {
  return /^watchfrag-[0-9a-f]{8}-[0-9]{14,17}\.md$/.test(fileName)
}

export function buildSnapshotWatchFragmentMarkdown(input: {
  url: string
  capturedAt: string
  scrollTop: number
  text: string
}): string {
  return [
    "---",
    `url: ${JSON.stringify(input.url)}`,
    `capturedAt: ${JSON.stringify(input.capturedAt)}`,
    `scrollTop: ${Math.max(0, Math.floor(input.scrollTop))}`,
    "source: bmxt-watch-fragment",
    "---",
    "",
    input.text
  ].join("\n")
}

function parseFragmentFile(raw: unknown): SnapshotWatchFragmentFile | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const o = raw as Partial<SnapshotWatchFragmentFile>
  if (typeof o.fileName !== "string" || typeof o.capturedAt !== "string" || typeof o.markdown !== "string") {
    return null
  }
  if (!isSnapshotWatchFragmentFileName(o.fileName)) {
    return null
  }
  return { fileName: o.fileName, capturedAt: o.capturedAt, markdown: o.markdown }
}

function parseStore(raw: unknown): FragmentStore {
  if (!raw || typeof raw !== "object") {
    return emptyStore()
  }
  const o = raw as Partial<FragmentStore>
  if (o.version !== 1 || !o.byUrl || typeof o.byUrl !== "object") {
    return emptyStore()
  }
  const byUrl: Record<string, SnapshotWatchFragmentFile[]> = {}
  for (const [url, files] of Object.entries(o.byUrl)) {
    const normalized = normalizeSnapshotWatchUrl(url)
    if (!normalized || !Array.isArray(files)) {
      continue
    }
    const kept: SnapshotWatchFragmentFile[] = []
    for (const item of files) {
      const parsed = parseFragmentFile(item)
      if (parsed) {
        kept.push(parsed)
      }
    }
    byUrl[normalized] = kept.slice(-MAX_SNAPSHOT_WATCH_FRAGMENTS)
  }
  return { version: 1, byUrl }
}

async function loadStore(): Promise<FragmentStore> {
  const result = await chrome.storage.local.get(SNAPSHOT_WATCH_FRAGMENTS_KEY)
  return parseStore(result[SNAPSHOT_WATCH_FRAGMENTS_KEY])
}

async function saveStore(store: FragmentStore): Promise<void> {
  await chrome.storage.local.set({ [SNAPSHOT_WATCH_FRAGMENTS_KEY]: store })
}

export async function appendSnapshotWatchFragmentFile(input: {
  url: string
  capturedAt: string
  scrollTop: number
  text: string
}): Promise<void> {
  const url = normalizeSnapshotWatchUrl(input.url)
  if (!url) {
    return
  }
  const store = await loadStore()
  const current = store.byUrl[url] ?? []
  const file: SnapshotWatchFragmentFile = {
    fileName: buildSnapshotWatchFragmentFileName(url, input.capturedAt),
    capturedAt: input.capturedAt,
    markdown: buildSnapshotWatchFragmentMarkdown({
      url,
      capturedAt: input.capturedAt,
      scrollTop: input.scrollTop,
      text: input.text
    })
  }
  const next = [...current.filter((item) => item.fileName !== file.fileName), file].slice(
    -MAX_SNAPSHOT_WATCH_FRAGMENTS
  )
  await saveStore({
    version: 1,
    byUrl: { ...store.byUrl, [url]: next }
  })
}

export async function clearSnapshotWatchFragmentFiles(urlRaw: string): Promise<void> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return
  }
  const store = await loadStore()
  if (store.byUrl[url] === undefined) {
    return
  }
  const byUrl = { ...store.byUrl }
  delete byUrl[url]
  await saveStore({ version: 1, byUrl })
}
