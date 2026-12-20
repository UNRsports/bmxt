/**
 * EN: BMXt-gate audit log (todo §38.C). Each gate decision and human action becomes one record of
 *     closed tokens (time, device, request type, verdict, approval active, reason) — never request
 *     content and never localized text. Validation and caps are Rust (`bmxt-security::audit`); the
 *     stored document carries a MAC under the vault grants key (`bmxt-vault`, scope `audit`).
 *     While locked nothing is written (there is no key, and no Family traffic either). A stored log
 *     that fails its MAC is discarded and replaced by a single `tamper` record.
 * JA: BMXt-gate の監査記録（todo §38.C）。判定や人の操作ごとに記号だけの 1 件を残す（時刻 · 端末 ·
 *     要求の種別 · 判定 · 承認中か · 理由）。要求の中身や訳語は残さない。検証と上限は Rust、保存文書には
 *     金庫の grants 鍵で MAC を付ける。ロック中は書かない。MAC が合わない記録は捨て、`tamper` 1 件に置き換える。
 */

import { SECURITY_AUDIT_KEY } from "../../extension-storage/keys.ts"
import { isGrantMac } from "../grant-mac/grant-mac.ts"
import { securityAuditAppend } from "../policy/policy-glue.ts"
import { loadTrustedUnlockedState } from "../vault/vault-store.ts"
import { vaultApprovalActive, vaultGrantsMac, vaultGrantsVerify } from "../vault/vault-wasm.ts"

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

/** EN: What a caller reports; time and approval state are filled in here. */
export type AuditEvent = {
  from: string
  kind: string
  verdict: AuditVerdict
  reason: string | null
}

export type AuditLoad =
  | { status: "ok"; records: AuditRecord[] }
  | { status: "locked" }
  | { status: "tampered" }

type AuditDocument = { version: 1; records: AuditRecord[]; mac: string }

const AUDIT_DOC_VERSION = 1

/** EN: Sender column for records that are not about a peer (tamper notice). */
export const AUDIT_LOCAL_SENDER = "local"

function decodeRecord(raw: unknown): AuditRecord | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const o = raw as Record<string, unknown>
  if (typeof o.atMs !== "number" || typeof o.from !== "string" || typeof o.kind !== "string") {
    return null
  }
  if (typeof o.approval !== "boolean") {
    return null
  }
  let reason: string | null = null
  if (typeof o.reason === "string") {
    reason = o.reason
  } else if (o.reason !== null) {
    return null
  }
  const verdict = AUDIT_VERDICTS.find((v) => v === o.verdict)
  if (verdict === undefined) {
    return null
  }
  return { atMs: o.atMs, from: o.from, kind: o.kind, verdict, approval: o.approval, reason }
}

function decodeRecords(raw: readonly unknown[]): AuditRecord[] | null {
  const out: AuditRecord[] = []
  for (const item of raw) {
    const record = decodeRecord(item)
    if (record === null) {
      return null
    }
    out.push(record)
  }
  return out
}

async function currentKey(): Promise<{ grants: string; approvalExpiresAtMs: number | null } | null> {
  const unlocked = await loadTrustedUnlockedState()
  if (unlocked === null) {
    return null
  }
  return { grants: unlocked.keys.grants, approvalExpiresAtMs: unlocked.approvalExpiresAtMs }
}

async function readWithKey(grantsKey: string): Promise<AuditLoad> {
  const stored = await chrome.storage.local.get(SECURITY_AUDIT_KEY)
  const raw: unknown = stored[SECURITY_AUDIT_KEY]
  if (raw === undefined) {
    return { status: "ok", records: [] }
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { status: "tampered" }
  }
  const doc = raw as Record<string, unknown>
  if (doc.version !== AUDIT_DOC_VERSION || !Array.isArray(doc.records) || !isGrantMac(doc.mac)) {
    return { status: "tampered" }
  }
  const valid = await vaultGrantsVerify(grantsKey, "audit", JSON.stringify(doc.records), doc.mac)
  if (!valid) {
    return { status: "tampered" }
  }
  const records = decodeRecords(doc.records)
  if (records === null) {
    return { status: "tampered" }
  }
  return { status: "ok", records }
}

async function writeWithKey(grantsKey: string, records: AuditRecord[]): Promise<boolean> {
  const mac = await vaultGrantsMac(grantsKey, "audit", JSON.stringify(records))
  if (mac.ok === false) {
    return false
  }
  const doc: AuditDocument = { version: AUDIT_DOC_VERSION, records, mac: mac.mac }
  await chrome.storage.local.set({ [SECURITY_AUDIT_KEY]: doc })
  return true
}

async function appendTo(
  records: AuditRecord[],
  record: AuditRecord,
  nowMs: number
): Promise<AuditRecord[] | null> {
  const next = await securityAuditAppend(JSON.stringify(records), JSON.stringify(record), nowMs)
  if (next === null) {
    return null
  }
  return decodeRecords(next)
}

function tamperRecord(nowMs: number): AuditRecord {
  return {
    atMs: nowMs,
    from: AUDIT_LOCAL_SENDER,
    kind: "audit",
    verdict: "tamper",
    approval: false,
    reason: null
  }
}

/** EN: Verified records (oldest first); `locked` without a key, `tampered` on a MAC mismatch. */
export async function loadAuditLog(): Promise<AuditLoad> {
  const key = await currentKey()
  if (key === null) {
    return { status: "locked" }
  }
  return readWithKey(key.grants)
}

async function appendNow(event: AuditEvent): Promise<boolean> {
  const key = await currentKey()
  if (key === null) {
    return false
  }
  const nowMs = Date.now()
  const approval = await vaultApprovalActive(key.approvalExpiresAtMs, nowMs)
  const record: AuditRecord = { atMs: nowMs, ...event, approval }
  const current = await readWithKey(key.grants)
  let base: AuditRecord[] = []
  if (current.status === "ok") {
    base = current.records
  } else {
    const restarted = await appendTo([], tamperRecord(nowMs), nowMs)
    if (restarted === null) {
      return false
    }
    base = restarted
  }
  const next = await appendTo(base, record, nowMs)
  if (next === null) {
    console.warn(`[bmxt-gate] audit record refused: ${event.kind}/${event.verdict}`)
    return false
  }
  return writeWithKey(key.grants, next)
}

let chain: Promise<unknown> = Promise.resolve()

/**
 * EN: Append one record. Writes are serialized (read → append → MAC → write) so concurrent gate
 *     events cannot overwrite each other. Never throws.
 * JA: 1 件追記する。読み · 追記 · MAC · 書きを直列化し、同時の判定で上書きし合わない。例外は出さない。
 */
export function recordAuditEvent(event: AuditEvent): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    try {
      return await appendNow(event)
    } catch (err) {
      console.warn("[bmxt-gate] audit append failed", err)
      return false
    }
  }
  const next = chain.then(run, run)
  chain = next
  return next
}

/**
 * EN: Re-MAC after a password change. A log that does not verify under the previous key is replaced
 *     by a `tamper` record.
 * JA: パスワード変更後に MAC を付け直す。以前の鍵で検証できない記録は `tamper` 1 件に置き換える。
 */
export async function rekeyAuditLog(previousGrantsKey: string, nextGrantsKey: string): Promise<void> {
  const current = await readWithKey(previousGrantsKey)
  if (current.status === "ok") {
    if (current.records.length > 0) {
      await writeWithKey(nextGrantsKey, current.records)
    }
    return
  }
  const nowMs = Date.now()
  const restarted = await appendTo([], tamperRecord(nowMs), nowMs)
  if (restarted !== null) {
    await writeWithKey(nextGrantsKey, restarted)
  }
}
