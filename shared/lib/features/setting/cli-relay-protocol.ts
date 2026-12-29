/**
 * EN: Validated messages for running localhost-CLI client calls inside the prompt document.
 *     Limits follow the storage_bridge_* / snapshot_file_* fields in bmxt-sync-wire.json.
 *     The CLI still applies its own path allowlist.
 * JA: localhost CLI クライアントの呼び出しをプロンプト頁で実行するための検証付きメッセージ。
 *     上限は bmxt-sync-wire.json の storage_bridge_* / snapshot_file_* に合わせる。
 *     パスの許可リストは引き続き CLI が適用する。
 */

import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import {
  isSafeSnapshotPath,
  snapshotMarkdownFileName,
  type SnapshotOpenStore
} from "../snapshot/snapshot-open-path.ts"
import { base64UrlToBytes, bytesToBase64Url } from "../sync/crypto/bytes.ts"
import { SETTINGS_APPLY_CHUNK_BYTES, SETTINGS_APPLY_MAX_CHUNKS } from "../sync/wire/wire.gen.ts"

const MAX_PATH_BYTES = 192
const MAX_DEVICE_ID_BYTES = 192
const MAX_LISTED_FILES = 520
const MAX_OPENED_PATH_BYTES = 1024
const MAX_DETAIL_BYTES = 2048
const MAX_ENCODED_CHARS = SETTINGS_APPLY_CHUNK_BYTES * SETTINGS_APPLY_MAX_CHUNKS

export type CliRelayPeer = {
  deviceId: string
  browser: "chrome" | "brave" | "firefox"
}

export type CliRelayFileReason = "needs_cli" | "update_cli" | "unknown_browser"

export type CliRelayBridgeResolve = { ok: true; peer: CliRelayPeer } | { ok: false; message: string }
export type CliRelayFileResolve = { ok: true; peer: CliRelayPeer } | { ok: false; reason: CliRelayFileReason }
export type CliRelayStageResult = { ok: true } | { ok: false; detail: string }
export type CliRelayOpenResult = { ok: true; openedPath: string } | { ok: false; detail: string }

export type CliRelayRequest =
  | { op: "bridge_resolve" }
  | { op: "bridge_put"; peer: CliRelayPeer; relPath: string; data: string }
  | { op: "bridge_get"; peer: CliRelayPeer; relPath: string }
  | { op: "bridge_list"; peer: CliRelayPeer }
  | { op: "file_resolve" }
  | { op: "file_stage"; peer: CliRelayPeer; fileName: string; data: string }
  | { op: "file_open"; peer: CliRelayPeer; store: SnapshotOpenStore; path: string }

export type CliRelayReply = { ok: true; value: unknown } | { ok: false; error: string }

type Fields = Record<string, unknown>

function asFields(raw: unknown): Fields | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  return raw as Fields
}

function isBoundedText(raw: unknown, maxBytes: number): raw is string {
  return typeof raw === "string" && raw.length <= maxBytes && !exceedsUtf8Bytes(raw, maxBytes)
}

function hasControlCharacter(text: string): boolean {
  for (const char of text) {
    const code = char.charCodeAt(0)
    if (code < 0x20 || code === 0x7f) {
      return true
    }
  }
  return false
}

export function clipRelayDetail(text: string): string {
  return clipUtf8(text, MAX_DETAIL_BYTES)
}

/** EN: Null when the file is larger than one wire transfer. */
export function encodeRelayBytes(bytes: Uint8Array): string | null {
  if (Math.ceil((bytes.length * 4) / 3) > MAX_ENCODED_CHARS) {
    return null
  }
  return bytesToBase64Url(bytes)
}

export function decodeRelayBytes(raw: unknown): Uint8Array | null {
  if (typeof raw !== "string" || raw.length > MAX_ENCODED_CHARS) {
    return null
  }
  if (raw.length === 0) {
    return new Uint8Array()
  }
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) {
    return null
  }
  return base64UrlToBytes(raw)
}

function isEncodedBytes(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > MAX_ENCODED_CHARS) {
    return false
  }
  return raw.length % 4 !== 1 && /^[A-Za-z0-9_-]*$/.test(raw)
}

function isBridgeRelPath(raw: unknown): raw is string {
  if (!isBoundedText(raw, MAX_PATH_BYTES) || raw.length === 0) {
    return false
  }
  if (raw.startsWith("/") || raw.includes("\\") || raw.includes("..")) {
    return false
  }
  return !hasControlCharacter(raw)
}

export function parseRelayPeer(raw: unknown): CliRelayPeer | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  const { deviceId, browser } = fields
  if (!isBoundedText(deviceId, MAX_DEVICE_ID_BYTES) || !/^[A-Za-z0-9._~+/=:-]+$/.test(deviceId)) {
    return null
  }
  if (browser !== "chrome" && browser !== "brave" && browser !== "firefox") {
    return null
  }
  return { deviceId, browser }
}

export function parseCliRelayRequest(raw: unknown): CliRelayRequest | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  const { op } = fields
  if (op === "bridge_resolve" || op === "file_resolve") {
    return { op }
  }
  const peer = parseRelayPeer(fields.peer)
  if (peer === null) {
    return null
  }
  const { relPath, data, fileName, store, path } = fields
  switch (op) {
    case "bridge_put":
      if (!isBridgeRelPath(relPath) || !isEncodedBytes(data)) {
        return null
      }
      return { op, peer, relPath, data }
    case "bridge_get":
      if (!isBridgeRelPath(relPath)) {
        return null
      }
      return { op, peer, relPath }
    case "bridge_list":
      return { op, peer }
    case "file_stage":
      if (typeof fileName !== "string" || snapshotMarkdownFileName(fileName) !== fileName) {
        return null
      }
      if (!isEncodedBytes(data)) {
        return null
      }
      return { op, peer, fileName, data }
    case "file_open":
      if (store !== "internal" && store !== "bridge") {
        return null
      }
      if (typeof path !== "string" || !isSafeSnapshotPath(path)) {
        return null
      }
      return { op, peer, store, path }
    default:
      return null
  }
}

export function parseCliRelayReply(raw: unknown): CliRelayReply | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  if (fields.ok === true) {
    return { ok: true, value: fields.value }
  }
  if (fields.ok === false && isBoundedText(fields.error, MAX_DETAIL_BYTES)) {
    return { ok: false, error: fields.error }
  }
  return null
}

export function parseRelayFileList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LISTED_FILES) {
    return null
  }
  const files: string[] = []
  for (const item of raw) {
    if (!isBoundedText(item, MAX_PATH_BYTES) || item.length === 0) {
      return null
    }
    files.push(item)
  }
  return files
}

export function parseRelayBridgeResolve(raw: unknown): CliRelayBridgeResolve | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  if (fields.ok === true) {
    const peer = parseRelayPeer(fields.peer)
    return peer === null ? null : { ok: true, peer }
  }
  if (fields.ok === false && isBoundedText(fields.message, MAX_DETAIL_BYTES)) {
    return { ok: false, message: fields.message }
  }
  return null
}

export function parseRelayFileResolve(raw: unknown): CliRelayFileResolve | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  if (fields.ok === true) {
    const peer = parseRelayPeer(fields.peer)
    return peer === null ? null : { ok: true, peer }
  }
  const { reason } = fields
  if (fields.ok === false && (reason === "needs_cli" || reason === "update_cli" || reason === "unknown_browser")) {
    return { ok: false, reason }
  }
  return null
}

function parseRelayFailure(fields: Fields): { ok: false; detail: string } | null {
  if (fields.ok === false && isBoundedText(fields.detail, MAX_DETAIL_BYTES)) {
    return { ok: false, detail: fields.detail }
  }
  return null
}

export function parseRelayStageResult(raw: unknown): CliRelayStageResult | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  if (fields.ok === true) {
    return { ok: true }
  }
  return parseRelayFailure(fields)
}

export function parseRelayOpenResult(raw: unknown): CliRelayOpenResult | null {
  const fields = asFields(raw)
  if (fields === null) {
    return null
  }
  if (fields.ok === true) {
    const { openedPath } = fields
    if (!isBoundedText(openedPath, MAX_OPENED_PATH_BYTES) || openedPath.length === 0) {
      return null
    }
    return { ok: true, openedPath }
  }
  return parseRelayFailure(fields)
}
