/**
 * EN: Typed reading of the Rust security view (`bmxt_gate::ops::view`). Shape checks only; any
 *     missing part reads as the safe empty value (no grants, audit locked, sender unknown).
 * JA: Rust のセキュリティ表示用データ（`bmxt_gate::ops::view`）の型付き読み取り。形の確認だけで、
 *     欠けた部分は安全側の空の値（許可なし · 監査はロック中 · 送り主は不明）として読む。
 */

export type SecuritySenderKind = "browser" | "cli" | "unknown"

export type PeerGrantFlags = { dom: boolean; capture: boolean }
export type PeerGrantMap = Record<string, PeerGrantFlags>
export type WindowGrantMap = Record<string, { expiresAtMs: number | null }>

export type RosterMemberView = {
  deviceId: string
  displayName: string | null
  senderKind: SecuritySenderKind
}

export const AUDIT_VERDICTS = [
  "allow",
  "hold",
  "deny",
  "approve",
  "refuse",
  "expire",
  "reject",
  "grant",
  "revoke",
  "blocked",
  "tamper"
] as const

export type AuditVerdict = (typeof AUDIT_VERDICTS)[number]

export type AuditRecord = {
  atMs: number
  from: string
  kind: string
  verdict: AuditVerdict
  approval: boolean
  reason: string | null
}

export type AuditLoad =
  | { status: "ok"; records: AuditRecord[] }
  | { status: "locked" }
  | { status: "tampered" }

export type GrantAlert = { scopes: ("peer" | "window")[]; detectedAtMs: number }

export type SecurityView = {
  peerGrants: PeerGrantMap
  windowGrants: WindowGrantMap
  rosterVerified: boolean
  roster: RosterMemberView[]
  audit: AuditLoad
  grantAlert: GrantAlert | null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function senderKindOf(value: unknown): SecuritySenderKind {
  return value === "browser" || value === "cli" ? value : "unknown"
}

function decodePeerGrants(raw: unknown): PeerGrantMap {
  const out: PeerGrantMap = {}
  if (!isObject(raw)) {
    return out
  }
  for (const [id, value] of Object.entries(raw)) {
    if (isObject(value) && typeof value.dom === "boolean" && typeof value.capture === "boolean") {
      out[id] = { dom: value.dom, capture: value.capture }
    }
  }
  return out
}

function decodeWindowGrants(raw: unknown): WindowGrantMap {
  const out: WindowGrantMap = {}
  if (!isObject(raw)) {
    return out
  }
  for (const [id, value] of Object.entries(raw)) {
    if (!isObject(value)) {
      continue
    }
    if (value.expiresAtMs === null) {
      out[id] = { expiresAtMs: null }
    } else if (typeof value.expiresAtMs === "number") {
      out[id] = { expiresAtMs: value.expiresAtMs }
    }
  }
  return out
}

function decodeRoster(raw: unknown): { verified: boolean; members: RosterMemberView[] } {
  if (!isObject(raw) || !Array.isArray(raw.members)) {
    return { verified: false, members: [] }
  }
  const members: RosterMemberView[] = []
  for (const m of raw.members) {
    if (isObject(m) && typeof m.deviceId === "string") {
      members.push({
        deviceId: m.deviceId,
        displayName: typeof m.displayName === "string" ? m.displayName : null,
        senderKind: senderKindOf(m.senderKind)
      })
    }
  }
  return { verified: raw.verified === true, members }
}

function decodeAuditRecord(raw: unknown): AuditRecord | null {
  if (!isObject(raw)) {
    return null
  }
  const verdict = AUDIT_VERDICTS.find((v) => v === raw.verdict)
  if (
    verdict === undefined ||
    typeof raw.atMs !== "number" ||
    typeof raw.from !== "string" ||
    typeof raw.kind !== "string" ||
    typeof raw.approval !== "boolean"
  ) {
    return null
  }
  const reason = typeof raw.reason === "string" ? raw.reason : null
  return { atMs: raw.atMs, from: raw.from, kind: raw.kind, verdict, approval: raw.approval, reason }
}

function decodeAudit(raw: unknown): AuditLoad {
  if (!isObject(raw)) {
    return { status: "locked" }
  }
  if (raw.status === "tampered") {
    return { status: "tampered" }
  }
  if (raw.status !== "ok" || !Array.isArray(raw.records)) {
    return { status: "locked" }
  }
  const records: AuditRecord[] = []
  for (const item of raw.records) {
    const record = decodeAuditRecord(item)
    if (record !== null) {
      records.push(record)
    }
  }
  return { status: "ok", records }
}

function decodeAlert(raw: unknown): GrantAlert | null {
  if (!isObject(raw) || !Array.isArray(raw.scopes) || typeof raw.detectedAtMs !== "number") {
    return null
  }
  const scopes: ("peer" | "window")[] = []
  for (const scope of raw.scopes) {
    if (scope === "peer" || scope === "window") {
      scopes.push(scope)
    }
  }
  return scopes.length === 0 ? null : { scopes, detectedAtMs: raw.detectedAtMs }
}

export function decodeSecurityView(raw: unknown): SecurityView {
  const view = isObject(raw) ? raw : {}
  const roster = decodeRoster(view.roster)
  return {
    peerGrants: decodePeerGrants(view.peerGrants),
    windowGrants: decodeWindowGrants(view.windowGrants),
    rosterVerified: roster.verified,
    roster: roster.members,
    audit: decodeAudit(view.audit),
    grantAlert: decodeAlert(view.grantAlert)
  }
}

/** EN: Display name for a device id from the view (null when the roster has none). */
export function rosterDisplayName(view: SecurityView, deviceId: string): string | null {
  const member = view.roster.find((m) => m.deviceId === deviceId)
  return member === undefined ? null : member.displayName
}
