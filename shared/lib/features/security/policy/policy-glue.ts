/**
 * EN: Typed wrappers over the `bmxt-security` WASM exports (decisions live in Rust).
 *     Every malformed WASM reply is treated as the safe outcome (deny / error).
 * JA: `bmxt-security` WASM の型付きラッパー（判定は Rust 側）。不正な応答は安全側に倒す。
 */

import {
  ensureBmxtCore,
  wasmSecurityEvaluate,
  wasmSecurityGrantExpiry,
  wasmSecurityHoldAdmit,
  wasmSecurityHoldExpire,
  wasmSecurityHoldTake,
  wasmSecurityNormalizeReason,
  wasmSecurityOffersWindowGrant
} from "../../bmxt-core/wasm-host.ts"

export type SecuritySenderKind = "browser" | "cli" | "unknown"

export type SecurityGrantDuration = "min15" | "hour1" | "browser_session"

export const SECURITY_GRANT_DURATIONS: readonly SecurityGrantDuration[] = [
  "min15",
  "hour1",
  "browser_session"
]

export type SecurityInboundMeta = {
  commandType: string
  from: string
  senderKind: SecuritySenderKind
  opKind: string | null
}

export type SecurityPeerGrant = { dom: boolean; capture: boolean }

export type SecurityWindowGrant = { expiresAtMs: number | null }

/** EN: Wire shape for Rust (`PolicyState`): grant lists, not maps. */
export type SecurityPolicyState = {
  remoteNavAccept: boolean
  peerGrants: (SecurityPeerGrant & { deviceId: string })[]
  windowGrants: (SecurityWindowGrant & { deviceId: string })[]
}

export type SecurityVerdict =
  | { verdict: "allow" }
  | { verdict: "hold" }
  | { verdict: "deny"; detail: string }

export type SecurityHoldEntry = {
  holdId: string
  requestId: string
  from: string
  requestType: string
  createdAtMs: number
  expiresAtMs: number
}

export type SecurityHoldQueue = { entries: SecurityHoldEntry[] }

export type SecurityAdmitOutcome =
  | "admitted"
  | "duplicate"
  | "queue_full"
  | "sender_full"
  | "invalid"

const INVALID_REQUEST_DETAIL = "security_invalid_request"

export async function ensureSecurityCore(): Promise<void> {
  await ensureBmxtCore()
}

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function isHoldEntry(value: unknown): value is SecurityHoldEntry {
  if (value === null || typeof value !== "object") {
    return false
  }
  const o = value as Record<string, unknown>
  return (
    typeof o.holdId === "string" &&
    typeof o.requestId === "string" &&
    typeof o.from === "string" &&
    typeof o.requestType === "string" &&
    typeof o.createdAtMs === "number" &&
    typeof o.expiresAtMs === "number"
  )
}

function parseQueue(value: unknown): SecurityHoldQueue | null {
  if (value === null || typeof value !== "object") {
    return null
  }
  const entries = (value as Record<string, unknown>).entries
  if (!Array.isArray(entries)) {
    return null
  }
  const out: SecurityHoldEntry[] = []
  for (const entry of entries) {
    if (!isHoldEntry(entry)) {
      return null
    }
    out.push(entry)
  }
  return { entries: out }
}

function parseEntries(value: unknown): SecurityHoldEntry[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter(isHoldEntry)
}

/** EN: Rust `evaluate`. Requires `ensureSecurityCore()` first. */
export function securityEvaluate(
  meta: SecurityInboundMeta,
  state: SecurityPolicyState,
  nowMs: number
): SecurityVerdict {
  const raw = wasmSecurityEvaluate(JSON.stringify(meta), JSON.stringify(state), nowMs)
  const o = parseObject(raw)
  if (o === null) {
    return { verdict: "deny", detail: INVALID_REQUEST_DETAIL }
  }
  if (o.verdict === "allow") {
    return { verdict: "allow" }
  }
  if (o.verdict === "hold") {
    return { verdict: "hold" }
  }
  const detail = typeof o.detail === "string" ? o.detail : INVALID_REQUEST_DETAIL
  return { verdict: "deny", detail }
}

export type HoldAdmitResult = {
  queue: SecurityHoldQueue
  outcome: SecurityAdmitOutcome
  expired: SecurityHoldEntry[]
}

const ADMIT_OUTCOMES: ReadonlySet<string> = new Set([
  "admitted",
  "duplicate",
  "queue_full",
  "sender_full",
  "invalid"
])

export function securityHoldAdmit(
  queue: SecurityHoldQueue,
  entry: { holdId: string; requestId: string; from: string; requestType: string },
  nowMs: number
): HoldAdmitResult | null {
  const o = parseObject(wasmSecurityHoldAdmit(JSON.stringify(queue), JSON.stringify(entry), nowMs))
  if (o === null) {
    return null
  }
  const next = parseQueue(o.queue)
  if (next === null || typeof o.outcome !== "string" || !ADMIT_OUTCOMES.has(o.outcome)) {
    return null
  }
  return {
    queue: next,
    outcome: o.outcome as SecurityAdmitOutcome,
    expired: parseEntries(o.expired)
  }
}

export function securityHoldExpire(
  queue: SecurityHoldQueue,
  nowMs: number
): { queue: SecurityHoldQueue; expired: SecurityHoldEntry[] } | null {
  const o = parseObject(wasmSecurityHoldExpire(JSON.stringify(queue), nowMs))
  if (o === null) {
    return null
  }
  const next = parseQueue(o.queue)
  if (next === null) {
    return null
  }
  return { queue: next, expired: parseEntries(o.expired) }
}

export function securityHoldTake(
  queue: SecurityHoldQueue,
  holdId: string,
  nowMs: number
): { queue: SecurityHoldQueue; entry: SecurityHoldEntry | null } | null {
  const o = parseObject(wasmSecurityHoldTake(JSON.stringify(queue), holdId, nowMs))
  if (o === null) {
    return null
  }
  const next = parseQueue(o.queue)
  if (next === null) {
    return null
  }
  return { queue: next, entry: isHoldEntry(o.entry) ? o.entry : null }
}

export type ReasonResult = { ok: true; reason: string | null } | { ok: false }

export function securityNormalizeReason(raw: unknown): ReasonResult {
  if (raw === undefined || raw === null) {
    return { ok: true, reason: null }
  }
  if (typeof raw !== "string") {
    return { ok: false }
  }
  const o = parseObject(wasmSecurityNormalizeReason(raw))
  if (o === null || o.ok !== true) {
    return { ok: false }
  }
  if (o.reason === null) {
    return { ok: true, reason: null }
  }
  if (typeof o.reason !== "string") {
    return { ok: false }
  }
  return { ok: true, reason: o.reason }
}

/** EN: `undefined` = invalid duration / clock (caller must not store a grant). */
export function securityGrantExpiry(
  duration: SecurityGrantDuration,
  nowMs: number
): SecurityWindowGrant | undefined {
  const o = parseObject(wasmSecurityGrantExpiry(duration, nowMs))
  if (o === null || !("expiresAtMs" in o)) {
    return undefined
  }
  if (o.expiresAtMs === null) {
    return { expiresAtMs: null }
  }
  if (typeof o.expiresAtMs !== "number") {
    return undefined
  }
  return { expiresAtMs: o.expiresAtMs }
}

export function securityOffersWindowGrant(kind: SecuritySenderKind): boolean {
  return wasmSecurityOffersWindowGrant(kind)
}
