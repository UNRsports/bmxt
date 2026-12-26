/**
 * EN: BMXT-WIRE/2 L2 inbound parse — size cap, JSON, generated structural validation.
 * JA: BMXT-WIRE/2 L2 受信解析 — サイズ上限・JSON・生成検証。
 */

import { exceedsUtf8Bytes } from "../../format/utf8-text.ts"
import { utf8ByteLength } from "../../format/utf8-text.ts"
import {
  INBOUND_MESSAGE_MAX_BYTES,
  readSyncBusCommand,
  SETTINGS_APPLY_CHUNK_BYTES,
  SETTINGS_APPLY_MAX_CHUNKS,
  type SyncBusCommand
} from "./wire.gen.ts"
import { WireValidationError } from "./wire-runtime.ts"

export type SyncWireParseResult =
  | { ok: true; command: SyncBusCommand }
  | {
      ok: false
      /** EN: Closed code (`too_large`, `bad_json`, `unknown_type`, `missing_field`, …). */
      code: string
      path: string
      /** EN: Set when code is `unknown_type` — receivers ignore without warning noise. */
      unknownType: string | null
    }

/**
 * EN: Cross-field rules the per-field schema cannot express (mirror of Rust `validate()`).
 * JA: フィールド単位スキーマで表せない横断規則（Rust `validate()` と同一）。
 */
const STORAGE_BRIDGE_BROWSERS = new Set(["chrome", "brave", "firefox"])

function crossFieldError(command: SyncBusCommand): SyncWireParseResult | null {
  if (command.type === "settings_apply") {
    if (command.setupSessionId.length === 0 || command.transferId.length === 0) {
      return { ok: false, code: "invalid", path: "$", unknownType: null }
    }
    if (
      command.total === 0 ||
      command.total > SETTINGS_APPLY_MAX_CHUNKS ||
      command.seq >= command.total
    ) {
      return { ok: false, code: "out_of_range", path: "$.seq", unknownType: null }
    }
    if (exceedsUtf8Bytes(command.data, SETTINGS_APPLY_CHUNK_BYTES)) {
      return { ok: false, code: "too_large", path: "$.data", unknownType: null }
    }
    return null
  }
  if (command.type === "storage_bridge_put") {
    if (command.transferId.length === 0 || command.relPath.length === 0) {
      return { ok: false, code: "invalid", path: "$", unknownType: null }
    }
    if (!STORAGE_BRIDGE_BROWSERS.has(command.browser)) {
      return { ok: false, code: "invalid", path: "$.browser", unknownType: null }
    }
    if (
      command.total === 0 ||
      command.total > SETTINGS_APPLY_MAX_CHUNKS ||
      command.seq >= command.total
    ) {
      return { ok: false, code: "out_of_range", path: "$.seq", unknownType: null }
    }
    if (exceedsUtf8Bytes(command.data, SETTINGS_APPLY_CHUNK_BYTES)) {
      return { ok: false, code: "too_large", path: "$.data", unknownType: null }
    }
    return null
  }
  if (command.type === "storage_bridge_get") {
    if (command.relPath.length === 0 || !STORAGE_BRIDGE_BROWSERS.has(command.browser)) {
      return { ok: false, code: "invalid", path: "$", unknownType: null }
    }
    return null
  }
  if (command.type === "storage_bridge_list") {
    if (!STORAGE_BRIDGE_BROWSERS.has(command.browser)) {
      return { ok: false, code: "invalid", path: "$.browser", unknownType: null }
    }
    return null
  }
  if (command.type === "snapshot_file_stage") {
    if (command.transferId.length === 0 || command.fileName.length === 0 || command.fileName.includes("/")) {
      return { ok: false, code: "invalid", path: "$", unknownType: null }
    }
    if (!STORAGE_BRIDGE_BROWSERS.has(command.browser)) {
      return { ok: false, code: "invalid", path: "$.browser", unknownType: null }
    }
    if (
      command.total === 0 ||
      command.total > SETTINGS_APPLY_MAX_CHUNKS ||
      command.seq >= command.total
    ) {
      return { ok: false, code: "out_of_range", path: "$.seq", unknownType: null }
    }
    if (exceedsUtf8Bytes(command.data, SETTINGS_APPLY_CHUNK_BYTES)) {
      return { ok: false, code: "too_large", path: "$.data", unknownType: null }
    }
    return null
  }
  if (command.type === "snapshot_file_open") {
    if (!STORAGE_BRIDGE_BROWSERS.has(command.browser)) {
      return { ok: false, code: "invalid", path: "$.browser", unknownType: null }
    }
    if (command.store !== "internal" && command.store !== "bridge") {
      return { ok: false, code: "invalid", path: "$.store", unknownType: null }
    }
    if (command.path.length === 0) {
      return { ok: false, code: "invalid", path: "$.path", unknownType: null }
    }
    return null
  }
  if (command.type === "storage_bridge_get_result") {
    if (command.total > SETTINGS_APPLY_MAX_CHUNKS) {
      return { ok: false, code: "out_of_range", path: "$.total", unknownType: null }
    }
    return null
  }
  if (command.type === "storage_bridge_get_chunk") {
    if (command.seq >= SETTINGS_APPLY_MAX_CHUNKS) {
      return { ok: false, code: "out_of_range", path: "$.seq", unknownType: null }
    }
    if (exceedsUtf8Bytes(command.data, SETTINGS_APPLY_CHUNK_BYTES)) {
      return { ok: false, code: "too_large", path: "$.data", unknownType: null }
    }
    return null
  }
  if (command.type === "storage_bridge_list_result") {
    for (const file of command.files) {
      if (file.length === 0 || utf8ByteLength(file) > 192) {
        return { ok: false, code: "invalid", path: "$.files", unknownType: null }
      }
    }
  }
  return null
}

export function parseSyncBusCommandValue(value: unknown): SyncWireParseResult {
  try {
    const command = readSyncBusCommand(value)
    const crossField = crossFieldError(command)
    if (crossField !== null) {
      return crossField
    }
    return { ok: true, command }
  } catch (err) {
    if (err instanceof WireValidationError) {
      return { ok: false, code: err.code, path: err.path, unknownType: err.unknownType }
    }
    return { ok: false, code: "invalid", path: "$", unknownType: null }
  }
}

export function parseSyncBusCommandText(text: string): SyncWireParseResult {
  if (text.length === 0 || exceedsUtf8Bytes(text, INBOUND_MESSAGE_MAX_BYTES)) {
    return { ok: false, code: "too_large", path: "$", unknownType: null }
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, code: "bad_json", path: "$", unknownType: null }
  }
  return parseSyncBusCommandValue(value)
}
