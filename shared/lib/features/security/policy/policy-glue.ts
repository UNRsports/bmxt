/**
 * EN: Typed wrappers over the `bmxt-security` WASM exports (decisions live in Rust).
 *     Every malformed WASM reply is treated as the safe outcome (deny / error).
 * JA: `bmxt-security` WASM の型付きラッパー（判定は Rust 側）。不正な応答は安全側に倒す。
 */

import {
  ensureBmxtCore,
  wasmSecurityAuditAppend,
  wasmSecurityAuthorize,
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

/** EN: `audit` — whether BMXt-gate records the decision (Rust `audit_worthy`; missing → record). */
export type SecurityVerdict =
  | { verdict: "allow"; audit: boolean }
  | { verdict: "hold"; audit: boolean }
  | { verdict: "deny"; detail: string; audit: boolean }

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
    return { verdict: "deny", detail: INVALID_REQUEST_DETAIL, audit: true }
  }
  const audit = o.audit !== false
  if (o.verdict === "allow") {
    return { verdict: "allow", audit }
  }
  if (o.verdict === "hold") {
    return { verdict: "hold", audit }
  }
  const detail = typeof o.detail === "string" ? o.detail : INVALID_REQUEST_DETAIL
  return { verdict: "deny", detail, audit }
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

/** EN: Permission-changing human actions BMXt-gate authorizes (todo §38). */
export type SecurityGateAction =
  | "approve_hold"
  | "grant_window"
  | "peer_allow"
  | "deny_hold"
  | "peer_deny"

export type SecurityAuthorizeDenyReason = "key_locked" | "approval_required" | "invalid_input"

export type SecurityAuthorizeInput = {
  action: SecurityGateAction
  keyOpen: boolean
  approvalExpiresAtMs: number | null
}

export type SecurityAuthorizeResult =
  | { ok: true }
  | { ok: false; reason: SecurityAuthorizeDenyReason }

const AUTHORIZE_DENY_REASONS: readonly SecurityAuthorizeDenyReason[] = [
  "key_locked",
  "approval_required",
  "invalid_input"
]

/** EN: Decode the crate reply; anything unexpected is a deny (fail-closed). */
export function decodeSecurityAuthorize(raw: string): SecurityAuthorizeResult {
  const o = parseObject(raw)
  if (o !== null && o.verdict === "allow") {
    return { ok: true }
  }
  if (o !== null && o.verdict === "deny" && typeof o.reason === "string") {
    const reason = AUTHORIZE_DENY_REASONS.find((r) => r === o.reason)
    if (reason !== undefined) {
      return { ok: false, reason }
    }
  }
  return { ok: false, reason: "invalid_input" }
}

export async function securityAuthorize(
  input: SecurityAuthorizeInput,
  nowMs: number
): Promise<SecurityAuthorizeResult> {
  await ensureBmxtCore()
  return decodeSecurityAuthorize(wasmSecurityAuthorize(JSON.stringify(input), nowMs))
}

/**
 * EN: Append one audit record in Rust (validated, trimmed). Returns the new record array, or null
 *     when Rust refused the input (the caller then leaves the stored log unchanged).
 */
export async function securityAuditAppend(
  recordsJson: string,
  recordJson: string,
  nowMs: number
): Promise<unknown[] | null> {
  await ensureBmxtCore()
  const o = parseObject(wasmSecurityAuditAppend(recordsJson, recordJson, nowMs))
  if (o === null || o.ok !== true || !Array.isArray(o.records)) {
    return null
  }
  return o.records
}

export function securityOffersWindowGrant(kind: SecuritySenderKind): boolean {
  return wasmSecurityOffersWindowGrant(kind)
}
