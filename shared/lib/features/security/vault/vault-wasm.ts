/**
 * EN: Typed calls into the bmxt-core WASM vault (todo §36). All crypto (Argon2id, AES-GCM, MAC,
 *     generation checks) runs in Rust; this file only supplies randomness and decodes replies.
 *     Vault operations themselves go through `vault-io.ts` (todo §38.K-2); what is left here is the
 *     grants MAC and `vaultCreate` for the e2e mesh helper.
 * JA: bmxt-core WASM の金庫への型付き呼び出し（todo §36）。暗号処理と世代判定はすべて Rust。
 *     ここでは乱数を渡し、返り値を読むだけ。金庫の操作は `vault-io.ts`（todo §38.K-2）を通し、ここに
 *     残るのは許可の MAC と e2e 用の `vaultCreate` だけ。
 */

import { ensureBmxtCore, wasmVaultCreate, wasmVaultGrantsMac, wasmVaultGrantsVerify } from "../../bmxt-core/wasm-host.ts"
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

/**
 * EN: Password length cap in UTF-8 bytes; same as Rust `INPUT_PASSWORD_MAX_BYTES`. Also the field's
 *     HTML `maxLength` (UTF-16 units), which never blocks a password within the byte cap.
 * JA: パスワードの上限（UTF-8 バイト）。Rust の `INPUT_PASSWORD_MAX_BYTES` と同じ。入力欄の HTML
 *     `maxLength`（UTF-16 単位）にも使い、バイト上限内のパスワードを妨げない。
 */
export const VAULT_PASSWORD_MAX_BYTES = 768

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
