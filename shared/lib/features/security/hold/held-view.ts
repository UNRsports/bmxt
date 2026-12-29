/**
 * EN: Held requests as shown in this BMXt window. The queue itself (caps, TTL, duplicates, frozen
 *     commands) lives in the Rust gate state; this store only keeps the latest `view` effect so
 *     React can render it. A reload drops every hold (safe side: nothing runs).
 * JA: この BMXt ウィンドウに表示する保留中の要求。保留の列そのもの（上限 · 期限 · 重複 · 凍結命令）は
 *     Rust の gate 状態にあり、ここは React が描くために最新の `view` 効果を保つだけ。
 *     再読み込みで全保留は破棄（安全側：何も実行されない）。
 */

import { senderLabelOf } from "../gate/sender-label.ts"
import type { SecuritySenderKind } from "../host/security-view.ts"

export type HeldField = { path: string; value: string }

/** EN: Built by Rust (`bmxt_gate::summary`): the request's own fields, JSON-escaped. */
export type HeldSummary = {
  requestType: string
  opKind: string | null
  fields: HeldField[]
  /** EN: Fields not shown because of the display cap. */
  hiddenFieldCount: number
}

export type HeldRequestView = {
  holdId: string
  from: string
  senderLabel: string
  senderKind: SecuritySenderKind
  offersWindowGrant: boolean
  /** EN: Rust offers the grant that lasts until this prompt window closes (todo §49). */
  offersPromptSession?: boolean
  reason: string | null
  summary: HeldSummary
  /** EN: Shown in the approval picker only; approval must repeat it (checked by Rust). */
  confirmCode: string
  createdAtMs: number
  expiresAtMs: number
  /** EN: The clock is stopped while the picker dialogue answers this request. */
  paused: boolean
}

export type HeldViewStore = {
  publish(raw: readonly unknown[]): void
  list(): readonly HeldRequestView[]
  subscribe(listener: () => void): () => void
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function decodeSummary(raw: unknown): HeldSummary | null {
  if (!isObject(raw) || typeof raw.requestType !== "string" || !Array.isArray(raw.fields)) {
    return null
  }
  const fields: HeldField[] = []
  for (const field of raw.fields) {
    if (!isObject(field) || typeof field.path !== "string" || typeof field.value !== "string") {
      return null
    }
    fields.push({ path: field.path, value: field.value })
  }
  return {
    requestType: raw.requestType,
    opKind: typeof raw.opKind === "string" ? raw.opKind : null,
    fields,
    hiddenFieldCount: typeof raw.hiddenFieldCount === "number" ? raw.hiddenFieldCount : 0
  }
}

/** EN: `null` for a malformed entry (not shown, so it cannot be approved from here). */
export function decodeHeldView(raw: unknown): HeldRequestView | null {
  if (!isObject(raw)) {
    return null
  }
  const summary = decodeSummary(raw.summary)
  if (
    summary === null ||
    typeof raw.holdId !== "string" ||
    typeof raw.from !== "string" ||
    typeof raw.offersWindowGrant !== "boolean" ||
    typeof raw.confirmCode !== "string" ||
    typeof raw.createdAtMs !== "number" ||
    typeof raw.expiresAtMs !== "number"
  ) {
    return null
  }
  const displayName = typeof raw.displayName === "string" ? raw.displayName : null
  const senderKind: SecuritySenderKind =
    raw.senderKind === "browser" || raw.senderKind === "cli" ? raw.senderKind : "unknown"
  return {
    holdId: raw.holdId,
    from: raw.from,
    senderLabel: senderLabelOf(displayName, raw.from),
    senderKind,
    offersWindowGrant: raw.offersWindowGrant,
    offersPromptSession: raw.offersPromptSession === true,
    reason: typeof raw.reason === "string" ? raw.reason : null,
    summary,
    confirmCode: raw.confirmCode,
    createdAtMs: raw.createdAtMs,
    expiresAtMs: raw.expiresAtMs,
    paused: raw.paused === true
  }
}

export function createHeldViewStore(): HeldViewStore {
  let snapshot: readonly HeldRequestView[] = []
  const listeners = new Set<() => void>()
  return {
    publish(raw) {
      const next: HeldRequestView[] = []
      for (const item of raw) {
        const view = decodeHeldView(item)
        if (view !== null) {
          next.push(view)
        }
      }
      snapshot = next
      for (const listener of listeners) {
        listener()
      }
    },
    list() {
      return snapshot
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
