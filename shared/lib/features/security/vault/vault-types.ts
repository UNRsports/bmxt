/**
 * EN: Password vault records (todo §36) and strict parsers. Pure — no chrome / WASM imports, so
 *     Node unit tests can load it.
 * JA: パスワード金庫の記録（todo §36）と厳格なパーサ。chrome / WASM を import しない純粋関数。
 */

/** EN: Must match `FAMILY_KEY_GENERATION` in Rust `bmxt-vault`. */
export const VAULT_KEY_GENERATION = 2
export const VAULT_RECORD_VERSION = 1
export const UNLOCKED_STATE_VERSION = 1

const B64URL_RE = /^[A-Za-z0-9_-]+$/
const KEY_B64_CHARS = 43
const SEED_B64_CHARS = 43
const FAMILY_ID_MIN = 8
const FAMILY_ID_MAX = 64
const ISO_MAX = 40

export type VaultKdf = {
  alg: "argon2id"
  mKib: number
  t: number
  p: number
  salt: string
}

/** EN: Stored document (same JSON as the CLI `config.json` `vault`). */
export type VaultDoc = {
  v: 1
  keyGen: number
  familyId: string | null
  kdf: VaultKdf
  nonce: string
  ct: string
}

export type VaultRecord = {
  version: 1
  doc: VaultDoc
  joinedAt: string
}

export type VaultKeys = {
  vault: string
  grants: string
  invite: string
}

export type FamilySecret = {
  familyId: string
  seedB64: string
}

export type UnlockedState = {
  v: 1
  keyGen: number
  familyId: string | null
  seedB64: string | null
  keys: VaultKeys
  /** EN: sudo-style approval session end (ms epoch), or null when no session is open. */
  approvalExpiresAtMs: number | null
  unlockedAt: number
}

export type VaultStatus =
  | { kind: "legacy" }
  | { kind: "none" }
  | { kind: "newer"; keyGen: number }
  | { kind: "locked"; familyId: string | null }
  | { kind: "unlocked"; familyId: string | null; approvalExpiresAtMs: number | null }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isB64(value: unknown, minLen: number, maxLen: number): value is string {
  return (
    typeof value === "string" &&
    value.length >= minLen &&
    value.length <= maxLen &&
    B64URL_RE.test(value)
  )
}

export function isFamilyId(value: unknown): value is string {
  return isB64(value, FAMILY_ID_MIN, FAMILY_ID_MAX)
}

export function isSeedB64(value: unknown): value is string {
  return isB64(value, SEED_B64_CHARS, SEED_B64_CHARS)
}

function isKeyB64(value: unknown): value is string {
  return isB64(value, KEY_B64_CHARS, KEY_B64_CHARS)
}

function isSafeInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max
}

export function parseVaultKdf(value: unknown): VaultKdf | null {
  if (!isRecord(value)) {
    return null
  }
  if (value.alg !== "argon2id") {
    return null
  }
  if (!isSafeInt(value.mKib, 1, 4_194_304) || !isSafeInt(value.t, 1, 64) || !isSafeInt(value.p, 1, 64)) {
    return null
  }
  if (!isB64(value.salt, 16, 64)) {
    return null
  }
  return { alg: "argon2id", mKib: value.mKib, t: value.t, p: value.p, salt: value.salt }
}

/**
 * EN: Shape check only (the generation and crypto are judged by Rust). `keyGen` absent → 1.
 * JA: 形の検査のみ（世代と暗号の判定は Rust）。`keyGen` が無ければ 1。
 */
export function parseVaultDoc(value: unknown): VaultDoc | null {
  if (!isRecord(value) || value.v !== 1) {
    return null
  }
  const keyGen = value.keyGen === undefined ? 1 : value.keyGen
  if (!isSafeInt(keyGen, 0, 1_000_000)) {
    return null
  }
  let familyId: string | null = null
  if (value.familyId !== undefined && value.familyId !== null) {
    if (!isFamilyId(value.familyId)) {
      return null
    }
    familyId = value.familyId
  }
  const kdf = parseVaultKdf(value.kdf)
  if (kdf === null || !isB64(value.nonce, 16, 16) || !isB64(value.ct, 22, 4096)) {
    return null
  }
  return { v: 1, keyGen, familyId, kdf, nonce: value.nonce, ct: value.ct }
}

export function parseVaultRecord(value: unknown): VaultRecord | null {
  if (!isRecord(value) || value.version !== VAULT_RECORD_VERSION) {
    return null
  }
  const doc = parseVaultDoc(value.doc)
  if (doc === null) {
    return null
  }
  const joinedAt = typeof value.joinedAt === "string" && value.joinedAt.length <= ISO_MAX ? value.joinedAt : ""
  return { version: 1, doc, joinedAt }
}

export function parseVaultKeys(value: unknown): VaultKeys | null {
  if (!isRecord(value)) {
    return null
  }
  if (!isKeyB64(value.vault) || !isKeyB64(value.grants) || !isKeyB64(value.invite)) {
    return null
  }
  return { vault: value.vault, grants: value.grants, invite: value.invite }
}

export function parseUnlockedState(value: unknown): UnlockedState | null {
  if (!isRecord(value) || value.v !== UNLOCKED_STATE_VERSION) {
    return null
  }
  if (value.keyGen !== VAULT_KEY_GENERATION) {
    return null
  }
  const keys = parseVaultKeys(value.keys)
  if (keys === null) {
    return null
  }
  const familyId = value.familyId ?? null
  const seedB64 = value.seedB64 ?? null
  if (familyId === null || seedB64 === null) {
    if (familyId !== null || seedB64 !== null) {
      return null
    }
  } else if (!isFamilyId(familyId) || !isSeedB64(seedB64)) {
    return null
  }
  const approval = value.approvalExpiresAtMs ?? null
  if (approval !== null && !isSafeInt(approval, 0, Number.MAX_SAFE_INTEGER)) {
    return null
  }
  if (!isSafeInt(value.unlockedAt, 0, Number.MAX_SAFE_INTEGER)) {
    return null
  }
  return {
    v: 1,
    keyGen: VAULT_KEY_GENERATION,
    familyId: familyId as string | null,
    seedB64: seedB64 as string | null,
    keys,
    approvalExpiresAtMs: approval as number | null,
    unlockedAt: value.unlockedAt
  }
}

/**
 * EN: Status from the raw storage values. `legacyPresent` = pre-§36 plain-text membership.
 *     An unlocked state is trusted only when it matches the stored vault's Family.
 * JA: 保存値から状態を決める。`legacyPresent` は §36 以前の平文の参加情報。
 *     解錠状態は保存済み金庫の Family と一致するときだけ信用する。
 */
export function deriveVaultStatus(
  legacyPresent: boolean,
  record: VaultRecord | null,
  unlocked: UnlockedState | null
): VaultStatus {
  if (legacyPresent) {
    return { kind: "legacy" }
  }
  if (record === null) {
    return { kind: "none" }
  }
  if (record.doc.keyGen < VAULT_KEY_GENERATION) {
    return { kind: "legacy" }
  }
  if (record.doc.keyGen > VAULT_KEY_GENERATION) {
    return { kind: "newer", keyGen: record.doc.keyGen }
  }
  if (unlocked === null || unlocked.familyId !== record.doc.familyId) {
    return { kind: "locked", familyId: record.doc.familyId }
  }
  return {
    kind: "unlocked",
    familyId: record.doc.familyId,
    approvalExpiresAtMs: unlocked.approvalExpiresAtMs
  }
}
