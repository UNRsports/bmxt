import type { TransferScope } from "../file-transfer/transfer-scope.ts"
import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { MAX_SNAPSHOT_WATCH_BODY_BYTES } from "../extension-storage/keys"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import { snapshotIdForFileName } from "./snapshot-bundle-layout.ts"
import {
  readInternalSnapshotBody,
  readInternalSnapshotRecord,
  writeSnapshotToInternalStore
} from "./snapshot-internal-store"
import { getExternalBundleHandleForSnapshots, writeSnapshotToExternalDir } from "./snapshot-external-store"
import { loadSnapshotStorageConfig } from "./snapshot-storage-config"
import { resolveSnapshotDestination } from "./snapshot-destination"
import { writeSnapshotToVaultDir } from "./snapshot-vault-store"
import { getSnapshotVaultDirectoryHandle } from "./snapshot-vault-persistence"
import { mirrorSnapshotToBridge } from "./snapshot-bridge-store"
import { buildSnapshotWatchMarkdown } from "./snapshot-watch-markdown.ts"
import { loadProtectedSnapshotFileNames } from "./snapshot-watch-store"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"
import type { SnapshotRuleStamp } from "./snapshot-rule-types.ts"
import type { SnapshotEntryMeta } from "./snapshot-types"

export type SnapshotWatchSaveResult =
  | { ok: true; fileName: string; mirrorWriteFailed: boolean; mirrorFailureReason?: string; capped: boolean }
  | { ok: false; reason: "capped" | "save_failed"; message: string }

export async function loadStoredSnapshotWatchMarkdown(fileName: string): Promise<string | null> {
  return await readInternalSnapshotBody(fileName)
}

async function mirrorWatchSnapshot(
  fileName: string,
  markdown: string,
  meta: SnapshotEntryMeta,
  scope: TransferScope | undefined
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
  await mirrorSnapshotToBridge(fileName, markdown, meta, scope)
}

export async function saveSnapshotWatchDocument(input: {
  fileName: string
  title: string
  url: string
  bodyText: string
  capture?: string
  rule?: SnapshotRuleStamp
  scope?: TransferScope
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
    const stored = await readInternalSnapshotRecord(input.fileName)
    if (stored !== null && !stored.writable) {
      throw new Error("stored snapshot has an unknown spec version")
    }
    await writeSnapshotToInternalStore(input.fileName, markdown, meta, {
      protect: true,
      protectedNames: await loadProtectedSnapshotFileNames()
    })
  } catch (e) {
    return {
      ok: false,
      reason: "save_failed",
      message: e instanceof Error ? e.message : String(e)
    }
  }
  let mirrorWriteFailed = false
  let mirrorFailureReason: string | undefined
  try {
    await mirrorWatchSnapshot(input.fileName, markdown, meta, input.scope)
  } catch (error) {
    console.warn(`[bmxt-snapshot-watch] mirror write failed for ${input.fileName}:`, error)
    mirrorWriteFailed = true
    mirrorFailureReason = error instanceof Error ? error.message : String(error)
  }
  return { ok: true, fileName: input.fileName, mirrorWriteFailed, mirrorFailureReason, capped: false }
}
