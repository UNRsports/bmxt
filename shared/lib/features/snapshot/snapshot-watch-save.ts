import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { MAX_SNAPSHOT_WATCH_BODY_BYTES } from "../extension-storage/keys"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import { snapshotIdForFileName } from "./snapshot-bundle-layout.ts"
import { isWritableSnapshot } from "./snapshot-markdown.ts"
import { loadSnapshotsInternalStore, writeSnapshotToInternalStore } from "./snapshot-internal-store"
import { getExternalBundleHandleForSnapshots, writeSnapshotToExternalDir } from "./snapshot-external-store"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config"
import { resolveSnapshotDestination } from "./snapshot-destination"
import { writeSnapshotToVaultDir } from "./snapshot-vault-store"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence"
import { mirrorSnapshotToBridge } from "./snapshot-bridge-store"
import { buildSnapshotWatchMarkdown } from "./snapshot-watch-markdown.ts"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"
import type { SnapshotRuleStamp } from "./snapshot-rule-types.ts"
import type { SnapshotEntryMeta } from "./snapshot-types"

export type SnapshotWatchSaveResult =
  | { ok: true; fileName: string; mirrorWriteFailed: boolean; capped: boolean }
  | { ok: false; reason: "capped" | "save_failed"; message: string }

export async function loadStoredSnapshotWatchMarkdown(fileName: string): Promise<string | null> {
  const store = await loadSnapshotsInternalStore()
  const markdown = store.files[fileName]
  return typeof markdown === "string" ? markdown : null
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
  bodyText: string
  capture?: string
  rule?: SnapshotRuleStamp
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
    bodyText,
    capture: input.capture,
    rule: input.rule
  })
  const meta: SnapshotEntryMeta = {
    id: snapshotIdForFileName(input.fileName),
    fileName: input.fileName,
    title,
    url: input.url,
    savedAt
  }
  try {
    const stored = await loadStoredSnapshotWatchMarkdown(input.fileName)
    if (stored !== null && !isWritableSnapshot(stored)) {
      throw new Error("stored snapshot has an unknown spec version")
    }
    await writeSnapshotToInternalStore(input.fileName, markdown, meta, { protect: true })
  } catch (e) {
    return {
      ok: false,
      reason: "save_failed",
      message: e instanceof Error ? e.message : String(e)
    }
  }
  let mirrorWriteFailed = false
  try {
    await mirrorWatchSnapshot(input.fileName, markdown, meta)
  } catch (error) {
    console.warn(`[bmxt-snapshot-watch] mirror write failed for ${input.fileName}:`, error)
    mirrorWriteFailed = true
  }
  return { ok: true, fileName: input.fileName, mirrorWriteFailed, capped: false }
}
