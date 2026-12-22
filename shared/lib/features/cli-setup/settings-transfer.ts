/**
 * EN: Pure helpers for `settings_apply` (todo §33.5): chunk reassembly and transfer-document
 *     validation. Mirrors Rust `setup_push.rs` (`SettingsTransferDocument`, v1).
 * JA: `settings_apply` 用の純粋ヘルパ（todo §33.5）。チャンク再構成と転送文書の検証。
 *     Rust `setup_push.rs`（`SettingsTransferDocument` v1）と対応。
 */

import { exceedsUtf8Bytes, utf8ByteLength } from "../format/utf8-text.ts"
import { base64UrlToBytes } from "../sync/crypto/bytes.ts"
import { SETTINGS_APPLY_CHUNK_BYTES, SETTINGS_APPLY_MAX_CHUNKS } from "../sync/wire/wire.gen.ts"

export { SETTINGS_APPLY_CHUNK_BYTES, SETTINGS_APPLY_MAX_CHUNKS }
export const SETTINGS_TRANSFER_VERSION = 1
/** EN: Lengths below are UTF-8 bytes (todo §40). */
const MAX_DOCUMENT_BYTES = SETTINGS_APPLY_CHUNK_BYTES * SETTINGS_APPLY_MAX_CHUNKS
const MAX_SETTINGS_JSON_BYTES = 600_000
const TRANSFER_ID_MAX_BYTES = 192
const MAX_FILES = 2
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const IMAGE_NAME_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}\.(png|jpe?g|webp)$/i

export type SettingsTransferChunk = {
  transferId: string
  seq: number
  total: number
  data: string
}

export type AssembleOutcome =
  | { kind: "partial" }
  | { kind: "complete"; text: string }
  | { kind: "error"; detail: string }

export type SettingsTransferDocument = {
  settingsJson: string
  files: Map<string, Uint8Array>
}

/**
 * EN: Reassemble one transfer at a time; chunks must arrive in order (seq 0..total-1).
 * JA: 転送は同時に 1 件。チャンクは順番通り（seq 0..total-1）でなければならない。
 */
export class SettingsTransferAssembler {
  private transferId: string | null = null
  private total = 0
  private nextSeq = 0
  private parts: string[] = []
  private bytes = 0

  reset(): void {
    this.transferId = null
    this.total = 0
    this.nextSeq = 0
    this.parts = []
    this.bytes = 0
  }

  push(chunk: SettingsTransferChunk): AssembleOutcome {
    if (
      !Number.isInteger(chunk.seq) ||
      !Number.isInteger(chunk.total) ||
      chunk.total < 1 ||
      chunk.total > SETTINGS_APPLY_MAX_CHUNKS ||
      chunk.seq < 0 ||
      chunk.seq >= chunk.total ||
      typeof chunk.data !== "string" ||
      exceedsUtf8Bytes(chunk.data, SETTINGS_APPLY_CHUNK_BYTES) ||
      typeof chunk.transferId !== "string" ||
      chunk.transferId.length === 0 ||
      exceedsUtf8Bytes(chunk.transferId, TRANSFER_ID_MAX_BYTES)
    ) {
      this.reset()
      return { kind: "error", detail: "invalid_chunk" }
    }
    if (chunk.seq === 0) {
      this.reset()
      this.transferId = chunk.transferId
      this.total = chunk.total
    } else if (
      chunk.transferId !== this.transferId ||
      chunk.total !== this.total ||
      chunk.seq !== this.nextSeq
    ) {
      this.reset()
      return { kind: "error", detail: "out_of_order" }
    }
    this.bytes += utf8ByteLength(chunk.data)
    if (this.bytes > MAX_DOCUMENT_BYTES) {
      this.reset()
      return { kind: "error", detail: "too_large" }
    }
    this.parts.push(chunk.data)
    this.nextSeq = chunk.seq + 1
    if (this.nextSeq < this.total) {
      return { kind: "partial" }
    }
    const text = this.parts.join("")
    this.reset()
    return { kind: "complete", text }
  }
}

/**
 * EN: Validate the reassembled document. Returns null on any schema / size / name violation.
 * JA: 再構成した文書を検証する。形式・サイズ・名前の違反があれば null。
 */
export function parseSettingsTransferDocument(text: string): SettingsTransferDocument | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null
  }
  const record = parsed as Record<string, unknown>
  if (record.v !== SETTINGS_TRANSFER_VERSION) {
    return null
  }
  if (
    typeof record.settingsJson !== "string" ||
    exceedsUtf8Bytes(record.settingsJson, MAX_SETTINGS_JSON_BYTES)
  ) {
    return null
  }
  if (!Array.isArray(record.files) || record.files.length > MAX_FILES) {
    return null
  }
  const files = new Map<string, Uint8Array>()
  for (const entry of record.files) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return null
    }
    const file = entry as Record<string, unknown>
    if (typeof file.name !== "string" || !IMAGE_NAME_PATTERN.test(file.name)) {
      return null
    }
    if (typeof file.dataB64 !== "string") {
      return null
    }
    const bytes = base64UrlToBytes(file.dataB64)
    if (bytes === null || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
      return null
    }
    if (files.has(file.name)) {
      return null
    }
    files.set(file.name, bytes)
  }
  return { settingsJson: record.settingsJson, files }
}
