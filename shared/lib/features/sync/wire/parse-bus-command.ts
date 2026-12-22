/**
 * EN: BMXT-WIRE/2 L2 inbound parse — size cap, JSON, generated structural validation.
 * JA: BMXT-WIRE/2 L2 受信解析 — サイズ上限・JSON・生成検証。
 */

import { exceedsUtf8Bytes } from "../../format/utf8-text.ts"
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
function crossFieldError(command: SyncBusCommand): SyncWireParseResult | null {
  if (command.type !== "settings_apply") {
    return null
  }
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
