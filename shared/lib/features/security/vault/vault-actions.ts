/**
 * EN: Vault operations for trusted extension UI and the background (todo §36 / §37). Passwords reach
 *     these functions only from the prompt's secret input (`password -…` dialogues; `type=password`,
 *     trusted key events).
 * JA: 金庫の操作（todo §36 / §37）。パスワードはプロンプトの秘密入力（`password -…` の対話。
 *     `type=password` · 人のキー操作のみ）からだけ渡される。
 */

import { generateFamilySeed } from "../../sync/crypto/family-crypto.ts"
import { rekeyPeerGrants } from "../peer-grants/peer-grants-store.ts"
import { rekeyWindowGrants } from "../window-grant/window-grant-store.ts"
import {
  clearUnlockedState,
  loadTrustedUnlockedState,
  loadUnlockedState,
  loadVaultRecord,
  loadVaultStatus,
  saveUnlockedState,
  saveVaultRecord
} from "./vault-store.ts"
import {
  UNLOCKED_STATE_VERSION,
  VAULT_KEY_GENERATION,
  VAULT_RECORD_VERSION,
  type FamilySecret,
  type UnlockedState,
  type VaultKeys,
  type VaultRecord
} from "./vault-types.ts"
import {
  VAULT_PASSWORD_MAX_CHARS,
  vaultApprovalActive,
  vaultApprovalExpiry,
  vaultCreate,
  vaultInviteSeal,
  vaultOpen,
  vaultReseal,
  vaultValidatePassword,
  type InvitePlain,
  type VaultErrorCode
} from "./vault-wasm.ts"

export type VaultActionError =
  | VaultErrorCode
  | "legacy_pending"
  | "no_vault"
  | "vault_exists"
  | "locked"
  | "newer_vault"
  | "session_unavailable"
  | "password_too_long_input"

export type VaultActionResult = { ok: true } | { ok: false; error: VaultActionError; keyGen?: number }

export const APPROVAL_SESSION_MINUTES = [5, 15] as const
export type ApprovalSessionMinutes = (typeof APPROVAL_SESSION_MINUTES)[number]

function nowIso(): string {
  return new Date().toISOString()
}

function tooLong(password: string): boolean {
  return password.length > VAULT_PASSWORD_MAX_CHARS
}

function unlockedFrom(
  keys: VaultKeys,
  family: FamilySecret | null,
  approvalExpiresAtMs: number | null
): UnlockedState {
  return {
    v: UNLOCKED_STATE_VERSION,
    keyGen: VAULT_KEY_GENERATION,
    familyId: family === null ? null : family.familyId,
    seedB64: family === null ? null : family.seedB64,
    keys,
    approvalExpiresAtMs,
    unlockedAt: Date.now()
  }
}

async function persist(record: VaultRecord, unlocked: UnlockedState): Promise<VaultActionResult> {
  await saveVaultRecord(record)
  const saved = await saveUnlockedState(unlocked)
  if (!saved) {
    return { ok: false, error: "session_unavailable" }
  }
  return { ok: true }
}

/** EN: First password (status `none`). The vault starts without a Family. */
export async function createVault(password: string): Promise<VaultActionResult> {
  if (tooLong(password)) {
    return { ok: false, error: "password_too_long_input" }
  }
  const status = await loadVaultStatus()
  if (status.kind === "legacy") {
    return { ok: false, error: "legacy_pending" }
  }
  if (status.kind !== "none") {
    return { ok: false, error: "vault_exists" }
  }
  const valid = await vaultValidatePassword(password)
  if (valid.ok === false) {
    return valid
  }
  const created = await vaultCreate(password, null)
  if (created.ok === false) {
    return created
  }
  const record: VaultRecord = { version: VAULT_RECORD_VERSION, doc: created.doc, joinedAt: "" }
  return persist(record, unlockedFrom(created.keys, created.family, null))
}

export async function unlockVault(password: string): Promise<VaultActionResult> {
  if (tooLong(password)) {
    return { ok: false, error: "password_too_long_input" }
  }
  const status = await loadVaultStatus()
  if (status.kind === "legacy") {
    return { ok: false, error: "legacy_pending" }
  }
  if (status.kind === "none") {
    return { ok: false, error: "no_vault" }
  }
  if (status.kind === "newer") {
    return { ok: false, error: "newer_vault", keyGen: status.keyGen }
  }
  const record = await loadVaultRecord()
  if (record === null) {
    return { ok: false, error: "no_vault" }
  }
  const opened = await vaultOpen(password, record.doc)
  if (opened.ok === false) {
    return opened
  }
  const saved = await saveUnlockedState(unlockedFrom(opened.keys, opened.family, null))
  if (!saved) {
    return { ok: false, error: "session_unavailable" }
  }
  return { ok: true }
}

export async function lockVault(): Promise<void> {
  await clearUnlockedState()
}

/**
 * EN: New password → new salt and new sub-keys; the Family secret is kept. Stored grants are
 *     re-MACed under the new grants key (grants that fail the old key are dropped).
 * JA: 新しいパスワードで salt とサブ鍵を作り直す（Family 鍵は維持）。grants 鍵が変わるため、保存済みの許可は
 *     新しい鍵で MAC を付け直す（古い鍵で検証できない許可は捨てる）。
 */
export async function changeVaultPassword(current: string, next: string): Promise<VaultActionResult> {
  if (tooLong(current) || tooLong(next)) {
    return { ok: false, error: "password_too_long_input" }
  }
  const record = await loadVaultRecord()
  if (record === null) {
    return { ok: false, error: "no_vault" }
  }
  const opened = await vaultOpen(current, record.doc)
  if (opened.ok === false) {
    return opened
  }
  const valid = await vaultValidatePassword(next)
  if (valid.ok === false) {
    return valid
  }
  const created = await vaultCreate(next, opened.family)
  if (created.ok === false) {
    return created
  }
  const previous = await loadUnlockedState()
  const approval = previous === null ? null : previous.approvalExpiresAtMs
  const nextRecord: VaultRecord = { version: VAULT_RECORD_VERSION, doc: created.doc, joinedAt: record.joinedAt }
  await rekeyPeerGrants(opened.keys.grants, created.keys.grants)
  await rekeyWindowGrants(opened.keys.grants, created.keys.grants, Date.now())
  return persist(nextRecord, unlockedFrom(created.keys, created.family, approval))
}

async function resealFamily(family: FamilySecret): Promise<VaultActionResult> {
  const unlocked = await loadTrustedUnlockedState()
  if (unlocked === null) {
    return { ok: false, error: "locked" }
  }
  const record = await loadVaultRecord()
  if (record === null) {
    return { ok: false, error: "no_vault" }
  }
  const resealed = await vaultReseal(unlocked.keys, record.doc, family)
  if (resealed.ok === false) {
    return resealed
  }
  const nextRecord: VaultRecord = { version: VAULT_RECORD_VERSION, doc: resealed.doc, joinedAt: nowIso() }
  return persist(nextRecord, unlockedFrom(unlocked.keys, family, unlocked.approvalExpiresAtMs))
}

/** EN: Create a new Family inside the unlocked vault when it has none. */
export async function ensureFamilyInVault(): Promise<VaultActionResult> {
  const unlocked = await loadTrustedUnlockedState()
  if (unlocked === null) {
    return { ok: false, error: "locked" }
  }
  if (unlocked.familyId !== null) {
    return { ok: true }
  }
  return resealFamily(generateFamilySeed())
}

/** EN: Join (replace) the Family inside the unlocked vault (invite v2 or `bmxt setup`). */
export async function joinFamilyInVault(family: FamilySecret): Promise<VaultActionResult> {
  return resealFamily(family)
}

/** EN: `bmxt-inv2.` code sealed under the vault password (KDF spec of this vault). */
export async function issueInviteCode(
  device: { deviceId: string; displayName: string }
): Promise<{ ok: true; code: string } | { ok: false; error: VaultActionError }> {
  const unlocked = await loadTrustedUnlockedState()
  if (unlocked === null) {
    return { ok: false, error: "locked" }
  }
  if (unlocked.familyId === null || unlocked.seedB64 === null) {
    return { ok: false, error: "invalid_family" }
  }
  const record = await loadVaultRecord()
  if (record === null) {
    return { ok: false, error: "no_vault" }
  }
  const plain: InvitePlain = {
    familyId: unlocked.familyId,
    seedB64: unlocked.seedB64,
    fromDeviceId: device.deviceId,
    fromDisplayName: device.displayName
  }
  const sealed = await vaultInviteSeal(unlocked.keys, record.doc, plain)
  if (sealed.ok === false) {
    return { ok: false, error: sealed.error }
  }
  return { ok: true, code: sealed.code }
}

/**
 * EN: sudo-style approval session. Re-checks the password against the vault, then (re)opens a
 *     5 / 15-minute session. Also unlocks the vault when it was locked.
 * JA: sudo 式承認セッション。パスワードを金庫で確かめ、5 / 15 分のセッションを開く（ロック中なら解錠も兼ねる）。
 */
export async function openApprovalSession(
  password: string,
  minutes: ApprovalSessionMinutes
): Promise<VaultActionResult> {
  if (tooLong(password)) {
    return { ok: false, error: "password_too_long_input" }
  }
  const status = await loadVaultStatus()
  if (status.kind === "legacy") {
    return { ok: false, error: "legacy_pending" }
  }
  if (status.kind === "none") {
    return { ok: false, error: "no_vault" }
  }
  if (status.kind === "newer") {
    return { ok: false, error: "newer_vault", keyGen: status.keyGen }
  }
  const record = await loadVaultRecord()
  if (record === null) {
    return { ok: false, error: "no_vault" }
  }
  const opened = await vaultOpen(password, record.doc)
  if (opened.ok === false) {
    return opened
  }
  const now = Date.now()
  const expiresAtMs = await vaultApprovalExpiry(minutes, now)
  if (expiresAtMs === null) {
    return { ok: false, error: "invalid_clock" }
  }
  const saved = await saveUnlockedState(unlockedFrom(opened.keys, opened.family, expiresAtMs))
  if (!saved) {
    return { ok: false, error: "session_unavailable" }
  }
  return { ok: true }
}

export async function closeApprovalSession(): Promise<void> {
  const unlocked = await loadUnlockedState()
  if (unlocked === null || unlocked.approvalExpiresAtMs === null) {
    return
  }
  await saveUnlockedState({ ...unlocked, approvalExpiresAtMs: null })
}

/** EN: True while the vault is unlocked and the approval session has not expired. */
export async function isApprovalSessionActive(nowMs: number): Promise<boolean> {
  const unlocked = await loadTrustedUnlockedState()
  if (unlocked === null) {
    return false
  }
  return vaultApprovalActive(unlocked.approvalExpiresAtMs, nowMs)
}
