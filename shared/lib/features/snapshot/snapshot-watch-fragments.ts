import { MAX_SNAPSHOT_WATCH_FRAGMENTS, SNAPSHOT_WATCH_FRAGMENTS_KEY } from "../extension-storage/keys.ts"
import { buildSnapshotWatchFragmentRelPath } from "./snapshot-watch-cache-path.ts"
import { snapshotWatchUrlHash } from "./snapshot-watch-filename.ts"
import { snapshotWatchTextFingerprint } from "./snapshot-watch-scroll.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

export type SnapshotWatchFragmentFile = {
  fileName: string
  relPath: string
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

export function snapshotWatchFragmentBody(markdown: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown)
  if (!match) {
    return markdown.trim()
  }
  return markdown.slice(match[0].length).replace(/^\n+/, "").trim()
}

function parseFragmentFile(url: string, raw: unknown): SnapshotWatchFragmentFile | null {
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
  const relPath =
    typeof o.relPath === "string" && o.relPath.length > 0
      ? o.relPath
      : buildSnapshotWatchFragmentRelPath(url, o.fileName)
  return { fileName: o.fileName, relPath, capturedAt: o.capturedAt, markdown: o.markdown }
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
      const parsed = parseFragmentFile(normalized, item)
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

async function mirrorFragment(file: SnapshotWatchFragmentFile): Promise<void> {
  try {
    const disk = await import("./snapshot-watch-cache-disk.ts")
    await disk.mirrorSnapshotWatchCacheFile(file.relPath, file.markdown)
  } catch {
    /* disk mirror is best-effort; internal cache remains canonical */
  }
}

async function deleteMirroredFragment(file: SnapshotWatchFragmentFile): Promise<void> {
  try {
    const disk = await import("./snapshot-watch-cache-disk.ts")
    await disk.deleteSnapshotWatchCacheFile(file.relPath)
  } catch {
    /* ignore missing disk copies */
  }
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
  const nextFingerprint = snapshotWatchTextFingerprint(input.text)
  const last = current[current.length - 1]
  if (last) {
    const lastBody = snapshotWatchFragmentBody(last.markdown)
    if (snapshotWatchTextFingerprint(lastBody) === nextFingerprint) {
      return
    }
  }
  const fileName = buildSnapshotWatchFragmentFileName(url, input.capturedAt)
  const file: SnapshotWatchFragmentFile = {
    fileName,
    relPath: buildSnapshotWatchFragmentRelPath(url, fileName),
    capturedAt: input.capturedAt,
    markdown: buildSnapshotWatchFragmentMarkdown({
      url,
      capturedAt: input.capturedAt,
      scrollTop: input.scrollTop,
      text: input.text
    })
  }
  const kept = [...current.filter((item) => item.fileName !== file.fileName), file]
  const dropped = kept.slice(0, Math.max(0, kept.length - MAX_SNAPSHOT_WATCH_FRAGMENTS))
  const next = kept.slice(-MAX_SNAPSHOT_WATCH_FRAGMENTS)
  await saveStore({
    version: 1,
    byUrl: { ...store.byUrl, [url]: next }
  })
  await mirrorFragment(file)
  for (const old of dropped) {
    await deleteMirroredFragment(old)
  }
}

export type SnapshotWatchFragmentSlice = {
  capturedAt: string
  scrollTop: number
  text: string
}

function fragmentScrollTop(markdown: string): number {
  const match = /^scrollTop:\s*(-?\d+)\s*$/m.exec(markdown)
  if (!match) {
    return 0
  }
  const value = Number(match[1])
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.floor(value))
}

export async function listSnapshotWatchFragmentSlices(
  urlRaw: string
): Promise<SnapshotWatchFragmentSlice[]> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return []
  }
  const store = await loadStore()
  const files = [...(store.byUrl[url] ?? [])]
  files.sort((left, right) => {
    const scroll = fragmentScrollTop(left.markdown) - fragmentScrollTop(right.markdown)
    if (scroll !== 0) {
      return scroll
    }
    return left.capturedAt.localeCompare(right.capturedAt)
  })
  return files.map((file) => ({
    capturedAt: file.capturedAt,
    scrollTop: fragmentScrollTop(file.markdown),
    text: snapshotWatchFragmentBody(file.markdown)
  }))
}

export async function listSnapshotWatchFragmentTexts(urlRaw: string): Promise<string[]> {
  const slices = await listSnapshotWatchFragmentSlices(urlRaw)
  return slices.map((slice) => slice.text)
}

export async function clearSnapshotWatchFragmentFiles(urlRaw: string): Promise<void> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return
  }
  const store = await loadStore()
  const current = store.byUrl[url]
  if (current === undefined) {
    return
  }
  const byUrl = { ...store.byUrl }
  delete byUrl[url]
  await saveStore({ version: 1, byUrl })
  for (const file of current) {
    await deleteMirroredFragment(file)
  }
}
