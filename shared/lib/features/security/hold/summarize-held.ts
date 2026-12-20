/**
 * EN: Display model of a held request — the request's own fields (envelope removed), so what the
 *     user approves is exactly what will run. Values are JSON-escaped (newlines / bidi stay visible)
 *     and rendered as React text only.
 * JA: 保留中の要求の表示モデル。要求そのもののフィールド（封筒は除外）をそのまま見せるため、
 *     承認した内容と実行内容が一致する。値は JSON エスケープし React のテキストとしてのみ描画する。
 */

import type { SyncBusCommand } from "../../sync/types.ts"

export type HeldField = { path: string; value: string }

export type HeldSummary = {
  requestType: string
  opKind: string | null
  fields: HeldField[]
  /** EN: Fields not shown because of the display cap. */
  hiddenFieldCount: number
}

const ENVELOPE_KEYS: ReadonlySet<string> = new Set([
  "type",
  "id",
  "from",
  "idempotencyKey",
  "reason"
])

export const HELD_MAX_FIELDS = 40
export const HELD_MAX_VALUE_CHARS = 240
const HELD_MAX_DEPTH = 4

function escapeForDisplay(value: unknown): string {
  let text: string
  if (typeof value === "string") {
    text = JSON.stringify(value)
  } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
    text = String(value)
  } else {
    text = JSON.stringify(value) ?? ""
  }
  // EN: Bidi controls survive JSON.stringify — make them visible as \u escapes.
  text = text.replace(/[\u202a-\u202e\u2066-\u2069]/g, (c) => {
    return `\\u${c.codePointAt(0)?.toString(16).padStart(4, "0") ?? "0000"}`
  })
  if (text.length > HELD_MAX_VALUE_CHARS) {
    return `${text.slice(0, HELD_MAX_VALUE_CHARS)}…`
  }
  return text
}

function flatten(value: unknown, path: string, depth: number, out: HeldField[]): void {
  if (Array.isArray(value)) {
    if (value.length === 0 || depth >= HELD_MAX_DEPTH) {
      out.push({ path, value: escapeForDisplay(value) })
      return
    }
    value.forEach((item, index) => {
      flatten(item, `${path}[${String(index)}]`, depth + 1, out)
    })
    return
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length === 0 || depth >= HELD_MAX_DEPTH) {
      out.push({ path, value: escapeForDisplay(value) })
      return
    }
    for (const [key, child] of entries) {
      flatten(child, path.length > 0 ? `${path}.${key}` : key, depth + 1, out)
    }
    return
  }
  if (value === undefined) {
    return
  }
  out.push({ path, value: escapeForDisplay(value) })
}

export function opKindOf(command: SyncBusCommand): string | null {
  if (!("op" in command)) {
    return null
  }
  const op: unknown = command.op
  if (op === null || typeof op !== "object") {
    return null
  }
  const kind = (op as Record<string, unknown>).kind
  return typeof kind === "string" ? kind : null
}

export function summarizeHeldCommand(command: SyncBusCommand): HeldSummary {
  const all: HeldField[] = []
  for (const [key, value] of Object.entries(command as Record<string, unknown>)) {
    if (ENVELOPE_KEYS.has(key)) {
      continue
    }
    flatten(value, key, 0, all)
  }
  const fields = all.slice(0, HELD_MAX_FIELDS)
  return {
    requestType: command.type,
    opKind: opKindOf(command),
    fields,
    hiddenFieldCount: all.length - fields.length
  }
}
