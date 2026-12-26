import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { MAX_SNAPSHOT_WATCH_BODY_BYTES } from "../extension-storage/keys"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import {
  loadSnapshotsInternalStore,
  writeSnapshotToInternalStore
} from "./snapshot-internal-store"
import { getExternalBundleHandleForSnapshots, writeSnapshotToExternalDir } from "./snapshot-external-store"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config"
import { resolveSnapshotDestination } from "./snapshot-destination"
import { writeSnapshotToVaultDir } from "./snapshot-vault-store"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence"
import { mirrorSnapshotToBridge } from "./snapshot-bridge-store"
import { buildSnapshotWatchMarkdown } from "./snapshot-watch-markdown.ts"
import type { SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"
import type { SnapshotEntryMeta } from "./snapshot-types"

export type SnapshotWatchSaveResult =
  | {
      ok: true
      fileName: string
      mirrorWriteFailed: boolean
      mirrorError: string | null
      capped: boolean
    }
  | { ok: false; reason: "capped" | "save_failed"; message: string }

function newSnapshotId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `snap-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function mirrorWatchSnapshot(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta
): Promise<void> {
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const dest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  if (dest === "internal") {
    return
  }
  if (dest === "vault") {
    const vaultRoot = await getSnapshotVaultDirectoryHandle()
    if (!vaultRoot) {
      throw new Error("obsidian vault directory handle missing")
    }
    await writeSnapshotToVaultDir(vaultRoot, fileName, markdown, meta)
    return
  }
  if (dest === "external") {
    const bundle = await getExternalBundleHandleForSnapshots()
    if (!bundle) {
      throw new Error("external directory handle missing")
    }
    await writeSnapshotToExternalDir(bundle, fileName, markdown, meta)
    return
  }
  await mirrorSnapshotToBridge(fileName, markdown, meta)
}

export async function saveSnapshotWatchDocument(input: {
  fileName: string
  title: string
  url: string
  capture: SnapshotWatchCaptureMode
  bodyText: string
  existingId?: string
}): Promise<SnapshotWatchSaveResult> {
  if (exceedsUtf8Bytes(input.bodyText, MAX_SNAPSHOT_WATCH_BODY_BYTES)) {
    return {
      ok: false,
      reason: "capped",
      message: "watch archive exceeded the size cap"
    }
  }
  const savedAt = new Date().toISOString()
  const title = stripSnapshotWatchTitleMark(input.title).trim() || "(no title)"
  const bodyText = clipUtf8(input.bodyText, MAX_SNAPSHOT_WATCH_BODY_BYTES)
  const markdown = buildSnapshotWatchMarkdown({
    title,
    url: input.url,
    savedAt,
    capture: input.capture,
    bodyText
  })
  const meta: SnapshotEntryMeta = {
    id: input.existingId && input.existingId.length > 0 ? input.existingId : newSnapshotId(),
    fileName: input.fileName,
    title,
    url: input.url,
    savedAt
  }
  try {
    await writeSnapshotToInternalStore(input.fileName, markdown, meta)
  } catch (e) {
    return {
      ok: false,
      reason: "save_failed",
      message: e instanceof Error ? e.message : String(e)
    }
  }
  let mirrorWriteFailed = false
  let mirrorError: string | null = null
  try {
    await mirrorWatchSnapshot(input.fileName, markdown, meta)
  } catch (first) {
    try {
      await mirrorWatchSnapshot(input.fileName, markdown, meta)
    } catch (second) {
      mirrorWriteFailed = true
      const chosen = second instanceof Error ? second : first
      mirrorError = chosen instanceof Error ? chosen.message : String(chosen)
    }
  }
  return { ok: true, fileName: input.fileName, mirrorWriteFailed, mirrorError, capped: false }
}

/** EN: Push the canonical internal watch Markdown to the disk mirror again. */
export async function remirrorSnapshotWatchFile(fileName: string): Promise<void> {
  const store = await loadSnapshotsInternalStore()
  const markdown = store.files[fileName]
  const meta = store.entries.find((entry) => entry.fileName === fileName)
  if (typeof markdown !== "string" || !meta) {
    return
  }
  try {
    await mirrorWatchSnapshot(fileName, markdown, meta)
  } catch {
    try {
      await mirrorWatchSnapshot(fileName, markdown, meta)
    } catch {
      /* mirror stays best-effort; internal store remains canonical */
    }
  }
}
