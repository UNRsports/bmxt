/**
 * EN: Typed calls into the bmxt-core WASM vault (todo §36). All crypto (Argon2id, AES-GCM, MAC,
 *     generation checks) runs in Rust; this file only supplies randomness and decodes replies.
 * JA: bmxt-core WASM の金庫への型付き呼び出し（todo §36）。暗号処理と世代判定はすべて Rust。
 *     ここでは乱数を渡し、返り値を読むだけ。
 */

import {
  ensureBmxtCore,
  wasmVaultApprovalActive,
  wasmVaultApprovalExpiry,
  wasmVaultCreate,
  wasmVaultGrantsMac,
  wasmVaultGrantsVerify,
  wasmVaultInviteInspect,
  wasmVaultInviteOpen,
  wasmVaultInviteSeal,
  wasmVaultOpen,
  wasmVaultReseal,
  wasmVaultValidatePassword
} from "../../bmxt-core/wasm-host.ts"
import {
  isFamilyId,
  isSeedB64,
  parseVaultDoc,
  parseVaultKeys,
  type FamilySecret,
  type VaultDoc,
  type VaultKeys
} from "./vault-types.ts"

/** EN: Error codes from Rust `VaultError::code` plus local decode failures. */
export type VaultErrorCode =
  | "invalid_document"
  | "invalid_kdf"
  | "invalid_key"
  | "invalid_family"
  | "invalid_invite"
  | "legacy_invite"
  | "older_generation"
  | "newer_generation"
  | "crypto"
  | "password_too_short"
  | "password_too_long"
  | "password_control_char"
  | "invalid_grants"
  | "invalid_clock"
  | "bad_reply"

export type VaultFailure = { ok: false; error: VaultErrorCode; keyGen?: number }
export type VaultResult<T> = ({ ok: true } & T) | VaultFailure

const KNOWN_ERRORS: ReadonlySet<string> = new Set<VaultErrorCode>([
  "invalid_document",
  "invalid_kdf",
  "invalid_key",
  "invalid_family",
  "invalid_invite",
  "legacy_invite",
  "older_generation",
  "newer_generation",
  "crypto",
  "password_too_short",
  "password_too_long",
  "password_control_char",
  "invalid_grants",
  "invalid_clock"
])

/** EN: Accepted password length cap before handing anything to WASM. */
export const VAULT_PASSWORD_MAX_CHARS = 256

function randomB64(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "")
}

function decode(raw: string): Record<string, unknown> | null {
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

function failure(reply: Record<string, unknown> | null): VaultFailure {
  if (reply !== null && reply.ok === false && typeof reply.error === "string" && KNOWN_ERRORS.has(reply.error)) {
    const out: VaultFailure = { ok: false, error: reply.error as VaultErrorCode }
    if (typeof reply.keyGen === "number" && Number.isSafeInteger(reply.keyGen)) {
      out.keyGen = reply.keyGen
    }
    return out
  }
  return { ok: false, error: "bad_reply" }
}

function familyFromReply(reply: Record<string, unknown>): FamilySecret | null | undefined {
  const familyId = reply.familyId ?? null
  const seedB64 = reply.seedB64 ?? null
  if (familyId === null && seedB64 === null) {
    return null
  }
  if (isFamilyId(familyId) && isSeedB64(seedB64)) {
    return { familyId, seedB64 }
  }
  return undefined
}

export type UnlockReply = { keys: VaultKeys; family: FamilySecret | null }

function unlockedFromReply(reply: Record<string, unknown> | null): VaultResult<UnlockReply> {
  if (reply === null || reply.ok !== true) {
    return failure(reply)
  }
  const keys = parseVaultKeys(reply.keys)
  const family = familyFromReply(reply)
  if (keys === null || family === undefined) {
    return { ok: false, error: "bad_reply" }
  }
  return { ok: true, keys, family }
}

export async function vaultValidatePassword(password: string): Promise<VaultResult<object>> {
  await ensureBmxtCore()
  const reply = decode(wasmVaultValidatePassword(password))
  if (reply !== null && reply.ok === true) {
    return { ok: true }
  }
  return failure(reply)
}

export async function vaultCreate(
  password: string,
  family: FamilySecret | null
): Promise<VaultResult<UnlockReply & { doc: VaultDoc }>> {
  await ensureBmxtCore()
  const reply = decode(wasmVaultCreate(password, JSON.stringify(family), randomB64(28)))
  const unlocked = unlockedFromReply(reply)
  if (unlocked.ok === false) {
    return unlocked
  }
  const doc = parseVaultDoc(reply?.doc)
  if (doc === null) {
    return { ok: false, error: "bad_reply" }
  }
  return { ...unlocked, doc }
}

export async function vaultOpen(password: string, doc: VaultDoc): Promise<VaultResult<UnlockReply>> {
  await ensureBmxtCore()
  return unlockedFromReply(decode(wasmVaultOpen(password, JSON.stringify(doc))))
}

export async function vaultReseal(
  keys: VaultKeys,
  doc: VaultDoc,
  family: FamilySecret | null
): Promise<VaultResult<{ doc: VaultDoc }>> {
  await ensureBmxtCore()
  const reply = decode(
    wasmVaultReseal(JSON.stringify(keys), JSON.stringify(doc), JSON.stringify(family), randomB64(12))
  )
  if (reply === null || reply.ok !== true) {
    return failure(reply)
  }
  const next = parseVaultDoc(reply.doc)
  if (next === null) {
    return { ok: false, error: "bad_reply" }
  }
  return { ok: true, doc: next }
}

export type InvitePlain = FamilySecret & { fromDeviceId: string; fromDisplayName: string }

export async function vaultInviteSeal(
  keys: VaultKeys,
  doc: VaultDoc,
  plain: InvitePlain
): Promise<VaultResult<{ code: string }>> {
  await ensureBmxtCore()
  const reply = decode(
    wasmVaultInviteSeal(JSON.stringify(keys), JSON.stringify(doc), JSON.stringify(plain), randomB64(12))
  )
  if (reply === null || reply.ok !== true || typeof reply.code !== "string") {
    return failure(reply)
  }
  return { ok: true, code: reply.code }
}

/** EN: Header-only check (legacy `bmxt1.` / generation) before asking for the password. */
export async function vaultInviteInspect(raw: string): Promise<VaultResult<{ keyGen: number }>> {
  await ensureBmxtCore()
  const reply = decode(wasmVaultInviteInspect(raw))
  if (reply === null || reply.ok !== true || typeof reply.keyGen !== "number") {
    return failure(reply)
  }
  return { ok: true, keyGen: reply.keyGen }
}

export async function vaultInviteOpen(password: string, raw: string): Promise<VaultResult<{ plain: InvitePlain }>> {
  await ensureBmxtCore()
  const reply = decode(wasmVaultInviteOpen(password, raw))
  if (reply === null || reply.ok !== true) {
    return failure(reply)
  }
  const plain = reply.plain
  if (plain === null || typeof plain !== "object") {
    return { ok: false, error: "bad_reply" }
  }
  const p = plain as Record<string, unknown>
  if (
    !isFamilyId(p.familyId) ||
    !isSeedB64(p.seedB64) ||
    typeof p.fromDeviceId !== "string" ||
    typeof p.fromDisplayName !== "string"
  ) {
    return { ok: false, error: "bad_reply" }
  }
  return {
    ok: true,
    plain: {
      familyId: p.familyId,
      seedB64: p.seedB64,
      fromDeviceId: p.fromDeviceId,
      fromDisplayName: p.fromDisplayName
    }
  }
}

export type GrantScope = "peer" | "window"

/** EN: MAC domains under the grants key: the two grant maps, the BMXt-gate audit log, the roster. */
export type MacScope = GrantScope | "audit" | "roster"

export async function vaultGrantsMac(
  grantsKey: string,
  scope: MacScope,
  grantsJson: string
): Promise<VaultResult<{ mac: string }>> {
  await ensureBmxtCore()
  const reply = decode(wasmVaultGrantsMac(grantsKey, scope, grantsJson))
  if (reply === null || reply.ok !== true || typeof reply.mac !== "string") {
    return failure(reply)
  }
  return { ok: true, mac: reply.mac }
}

export async function vaultGrantsVerify(
  grantsKey: string,
  scope: MacScope,
  grantsJson: string,
  mac: string
): Promise<boolean> {
  await ensureBmxtCore()
  return wasmVaultGrantsVerify(grantsKey, scope, grantsJson, mac)
}

/** EN: Approval session end for 5 / 15 minutes (other values are refused by Rust). */
export async function vaultApprovalExpiry(minutes: number, nowMs: number): Promise<number | null> {
  await ensureBmxtCore()
  const reply = decode(wasmVaultApprovalExpiry(minutes, nowMs))
  if (reply === null || reply.ok !== true || typeof reply.expiresAtMs !== "number") {
    return null
  }
  return reply.expiresAtMs
}

export async function vaultApprovalActive(expiresAtMs: number | null, nowMs: number): Promise<boolean> {
  await ensureBmxtCore()
  return wasmVaultApprovalActive(expiresAtMs === null ? -1 : expiresAtMs, nowMs)
}
