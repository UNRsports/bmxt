import { assertSnapshotOverwritable, canOverwriteSnapshot } from "./snapshot-markdown.ts"
import { loadUiSettingsDirectoryHandle } from "../setting/settings-handle-db"
import {
  SNAPSHOTS_BUNDLE_DIR,
  SNAPSHOTS_INDEX_JSON_NAME,
  hasUnknownSnapshotIndexVersion,
  isListedSnapshotFileName,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import type { SnapshotEntryMeta, SnapshotSource, SnapshotsIndexJson } from "./snapshot-types"
import {
  SnapshotFileTooLargeError,
  assertSnapshotFileFits,
  isSnapshotFileWithinLimit
} from "./snapshot-file-limit.ts"

async function verifyReadPermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  if ((await handle.queryPermission({ mode: "read" })) === "granted") {
    return true
  }
  if ((await handle.requestPermission({ mode: "read" })) === "granted") {
    return true
  }
  return false
}

async function verifyReadWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  if ((await handle.queryPermission({ mode: "readwrite" })) === "granted") {
    return true
  }
  if ((await handle.requestPermission({ mode: "readwrite" })) === "granted") {
    return true
  }
  return false
}

export async function resolveExternalSnapshotsDir(
  bundle: FileSystemDirectoryHandle,
  create: boolean
): Promise<FileSystemDirectoryHandle> {
  return bundle.getDirectoryHandle(SNAPSHOTS_BUNDLE_DIR, { create })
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

async function readFileText(dir: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  try {
    const fileHandle = await dir.getFileHandle(name)
    const file = await fileHandle.getFile()
    if (!isSnapshotFileWithinLimit(file.size)) {
      throw new SnapshotFileTooLargeError(name)
    }
    return await file.text()
  } catch (error) {
    if (error instanceof SnapshotFileTooLargeError) {
      throw error
    }
    return null
  }
}

async function writeFileText(
  dir: FileSystemDirectoryHandle,
  name: string,
  text: string
): Promise<void> {
  assertSnapshotFileFits(text)
  const fileHandle = await dir.getFileHandle(name, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(text)
  await writable.close()
}

export async function loadExternalSnapshotsIndex(
  snapshotsDir: FileSystemDirectoryHandle
): Promise<SnapshotsIndexJson> {
  const text = await readFileText(snapshotsDir, SNAPSHOTS_INDEX_JSON_NAME)
  if (!text) {
    return { version: 1, entries: [] }
  }
  try {
    return parseIndexJson(JSON.parse(text))
  } catch {
    return { version: 1, entries: [] }
  }
}

async function assertExternalSnapshotsIndexWritable(
  snapshotsDir: FileSystemDirectoryHandle
): Promise<void> {
  const current = await readFileText(snapshotsDir, SNAPSHOTS_INDEX_JSON_NAME)
  if (hasUnknownSnapshotIndexVersion(current)) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOTS_INDEX_JSON_NAME)
  }
}

export async function saveExternalSnapshotsIndex(
  snapshotsDir: FileSystemDirectoryHandle,
  index: SnapshotsIndexJson
): Promise<void> {
  await assertExternalSnapshotsIndexWritable(snapshotsDir)
  const text = `${JSON.stringify(index, null, 2)}\n`
  await writeFileText(snapshotsDir, SNAPSHOTS_INDEX_JSON_NAME, text)
}

export async function writeSnapshotToExternalDir(
  bundle: FileSystemDirectoryHandle,
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta
): Promise<string> {
  const allowed = await verifyReadWritePermission(bundle)
  if (!allowed) {
    throw new Error("permission denied")
  }
  const snapshotsDir = await resolveExternalSnapshotsDir(bundle, true)
  await assertExternalSnapshotsIndexWritable(snapshotsDir)
  assertSnapshotOverwritable(await readFileText(snapshotsDir, fileName), markdown, fileName)
  await writeFileText(snapshotsDir, fileName, markdown)
  const index = await loadExternalSnapshotsIndex(snapshotsDir)
  const withoutDup = index.entries.filter((e) => e.fileName !== fileName)
  const entries = [meta, ...withoutDup]
  await saveExternalSnapshotsIndex(snapshotsDir, { version: 1, entries })
  return `${SNAPSHOTS_BUNDLE_DIR}/${fileName}`
}

export async function listExternalSnapshotSources(): Promise<SnapshotSource[] | null> {
  const bundle = await loadUiSettingsDirectoryHandle()
  if (!bundle) {
    return null
  }
  const allowed = await verifyReadPermission(bundle)
  if (!allowed) {
    return null
  }
  let snapshotsDir: FileSystemDirectoryHandle
  try {
    snapshotsDir = await resolveExternalSnapshotsDir(bundle, false)
  } catch {
    return []
  }
  const index = await loadExternalSnapshotsIndex(snapshotsDir)
  const out: SnapshotSource[] = []
  for (const meta of index.entries) {
    if (!isListedSnapshotFileName(meta.fileName)) {
      continue
    }
    out.push({
      meta,
      read: () => readFileText(snapshotsDir, meta.fileName),
      path: `${SNAPSHOTS_BUNDLE_DIR}/${meta.fileName}`
    })
  }
  return out
}

export async function getExternalBundleHandleForSnapshots(): Promise<FileSystemDirectoryHandle | null> {
  return loadUiSettingsDirectoryHandle()
}

export async function writeAllSnapshotsToExternalBundle(
  bundle: FileSystemDirectoryHandle,
  sources: readonly SnapshotSource[]
): Promise<number> {
  const allowed = await verifyReadWritePermission(bundle)
  if (!allowed) {
    throw new Error("permission denied")
  }
  const snapshotsDir = await resolveExternalSnapshotsDir(bundle, true)
  await assertExternalSnapshotsIndexWritable(snapshotsDir)
  const previous = await loadExternalSnapshotsIndex(snapshotsDir)
  const entries: SnapshotEntryMeta[] = []
  let written = 0
  for (const source of sources) {
    const markdown = await source.read()
    if (markdown === null) {
      continue
    }
    const doc = { fileName: source.meta.fileName, markdown, meta: source.meta }
    const existing = await readFileText(snapshotsDir, doc.fileName)
    if (!canOverwriteSnapshot(existing, doc.markdown)) {
      const kept = previous.entries.find((entry) => entry.fileName === doc.fileName)
      entries.push(kept ?? doc.meta)
      continue
    }
    await writeFileText(snapshotsDir, doc.fileName, doc.markdown)
    entries.push(doc.meta)
    written += 1
  }
  entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  await saveExternalSnapshotsIndex(snapshotsDir, { version: 1, entries })
  return written
}

export function externalSnapshotPath(fileName: string): string {
  return `${SNAPSHOTS_BUNDLE_DIR}/${fileName}`
}
