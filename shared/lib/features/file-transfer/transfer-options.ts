import { clipUtf8 } from "../format/utf8-text.ts"
import type { TransferScope } from "./transfer-scope.ts"

/** EN: `snapshots/index.json` entry the CLI records after committing a snapshot. */
export type TransferIndexEntry = { title: string; url: string; savedAt: string }

/** EN: A file already in the internal snapshot store, which the prompt document can read itself. */
export type StoredFileRef = { kind: "snapshot" | "cache"; fileName: string }

export type TransferWriteOptions = {
  scope?: TransferScope
  stored?: StoredFileRef
  index?: TransferIndexEntry
}

export const INDEX_TITLE_MAX_BYTES = 2048
export const INDEX_URL_MAX_BYTES = 8192
export const INDEX_SAVED_AT_MAX_BYTES = 64

export function clipIndexEntry(entry: TransferIndexEntry): TransferIndexEntry {
  return {
    title: clipUtf8(entry.title, INDEX_TITLE_MAX_BYTES),
    url: clipUtf8(entry.url, INDEX_URL_MAX_BYTES),
    savedAt: clipUtf8(entry.savedAt, INDEX_SAVED_AT_MAX_BYTES)
  }
}
