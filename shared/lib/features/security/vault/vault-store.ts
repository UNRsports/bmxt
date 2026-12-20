/**
 * EN: Vault persistence (todo §36). The sealed document lives in `chrome.storage.local`; the
 *     unlocked keys and the approval session live only in `chrome.storage.session` (trusted
 *     contexts, cleared when the browser session ends). Interpreting the stored values and the
 *     vault status is Rust (`bmxt_vault::storage_state`, todo §38.G); this file reads and writes.
 * JA: 金庫の保存（todo §36）。封印済み文書は `chrome.storage.local`、解錠中の鍵と承認セッションは
 *     `chrome.storage.session` のみ（信頼済みコンテキスト専用 · ブラウザ終了で消える）。保存値の解釈と
 *     状態の判定は Rust（`bmxt_vault::storage_state`、todo §38.G）で、ここは読み書きだけ。
 */

import { ensureBmxtCore, wasmSecurityVaultState } from "../../bmxt-core/wasm-host.ts"
import {
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY
} from "../../extension-storage/keys.ts"
import {
  parseVaultDoc,
  parseVaultKeys,
  VAULT_KEY_GENERATION,
  type UnlockedState,
  type VaultRecord,
  type VaultStatus
} from "./vault-types.ts"

function sessionArea(): chrome.storage.StorageArea | null {
  return chrome.storage?.session ?? null
}

type VaultStorageState = {
  status: VaultStatus
  record: VaultRecord | null
  unlocked: UnlockedState | null
  trusted: UnlockedState | null
}

const NO_VAULT: VaultStorageState = { status: { kind: "none" }, record: null, unlocked: null, trusted: null }

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

function decodeStatus(raw: unknown): VaultStatus {
  if (!isObject(raw)) {
    return { kind: "none" }
  }
  switch (raw.kind) {
    case "legacy":
      return { kind: "legacy" }
    case "newer":
      return { kind: "newer", keyGen: optionalNumber(raw.keyGen) ?? 0 }
    case "locked":
      return { kind: "locked", familyId: optionalString(raw.familyId) }
    case "unlocked":
      return {
        kind: "unlocked",
        familyId: optionalString(raw.familyId),
        approvalExpiresAtMs: optionalNumber(raw.approvalExpiresAtMs)
      }
    default:
      return { kind: "none" }
  }
}

function decodeRecord(raw: unknown): VaultRecord | null {
  if (!isObject(raw)) {
    return null
  }
  const doc = parseVaultDoc(raw.doc)
  if (doc === null) {
    return null
  }
  return { version: 1, doc, joinedAt: optionalString(raw.joinedAt) ?? "" }
}

function decodeUnlocked(raw: unknown): UnlockedState | null {
  if (!isObject(raw) || typeof raw.unlockedAt !== "number") {
    return null
  }
  const keys = parseVaultKeys(raw.keys)
  if (keys === null) {
    return null
  }
  return {
    v: 1,
    keyGen: VAULT_KEY_GENERATION,
    familyId: optionalString(raw.familyId),
    seedB64: optionalString(raw.seedB64),
    keys,
    approvalExpiresAtMs: optionalNumber(raw.approvalExpiresAtMs),
    unlockedAt: raw.unlockedAt
  }
}

function rawJson(value: unknown): string {
  return value === undefined ? "" : JSON.stringify(value)
}

/** EN: One read of the three stored values, interpreted by Rust. */
async function loadVaultStorageState(): Promise<VaultStorageState> {
  const area = sessionArea()
  const [local, session] = await Promise.all([
    chrome.storage.local.get([SECURITY_VAULT_KEY, SYNC_FAMILY_MEMBERSHIP_KEY]),
    area === null ? Promise.resolve({} as Record<string, unknown>) : area.get(SECURITY_UNLOCKED_KEY)
  ])
  await ensureBmxtCore()
  let reply: unknown
  try {
    reply = JSON.parse(
      wasmSecurityVaultState(
        local[SYNC_FAMILY_MEMBERSHIP_KEY] !== undefined,
        rawJson(local[SECURITY_VAULT_KEY]),
        rawJson(session[SECURITY_UNLOCKED_KEY])
      )
    )
  } catch {
    return NO_VAULT
  }
  if (!isObject(reply)) {
    return NO_VAULT
  }
  return {
    status: decodeStatus(reply.status),
    record: decodeRecord(reply.record),
    unlocked: decodeUnlocked(reply.unlocked),
    trusted: decodeUnlocked(reply.trusted)
  }
}

export async function loadVaultRecord(): Promise<VaultRecord | null> {
  return (await loadVaultStorageState()).record
}

export async function saveVaultRecord(record: VaultRecord): Promise<void> {
  await chrome.storage.local.set({ [SECURITY_VAULT_KEY]: record })
}

export async function loadUnlockedState(): Promise<UnlockedState | null> {
  return (await loadVaultStorageState()).unlocked
}

export async function saveUnlockedState(state: UnlockedState): Promise<boolean> {
  const area = sessionArea()
  if (area === null) {
    return false
  }
  await area.set({ [SECURITY_UNLOCKED_KEY]: state })
  return true
}

export async function clearUnlockedState(): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  await area.remove(SECURITY_UNLOCKED_KEY)
}

/**
 * EN: End the approval session but keep the vault unlocked (sudo ticket of the closed prompt window;
 *     the keys stay until `password -lock` or the end of the browser session, like a login keyring).
 * JA: 承認セッションだけを終え、解錠は保つ（閉じたプロンプト窓の sudo 承認に相当。鍵はログイン時の
 *     キーリングと同じく `password -lock` かブラウザ終了まで残る）。
 */
export async function clearApprovalSession(): Promise<void> {
  const unlocked = await loadUnlockedState()
  if (unlocked === null || unlocked.approvalExpiresAtMs === null) {
    return
  }
  await saveUnlockedState({ ...unlocked, approvalExpiresAtMs: null })
}

export async function hasLegacyMembership(): Promise<boolean> {
  const stored = await chrome.storage.local.get(SYNC_FAMILY_MEMBERSHIP_KEY)
  return stored[SYNC_FAMILY_MEMBERSHIP_KEY] !== undefined
}

/**
 * EN: Unlocked state only when Rust trusts it (it belongs to the stored current-generation vault).
 * JA: Rust が信用した解錠状態（保存済みの現行世代の金庫に属するもの）だけを返す。
 */
export async function loadTrustedUnlockedState(): Promise<UnlockedState | null> {
  return (await loadVaultStorageState()).trusted
}

export async function loadVaultStatus(): Promise<VaultStatus> {
  return (await loadVaultStorageState()).status
}

/**
 * EN: Fires when the vault, unlocked state or legacy membership changes in any context.
 * JA: いずれかのコンテキストで金庫 · 解錠状態 · 旧参加情報が変わったときに呼ばれる。
 */
export function subscribeVaultChanges(listener: () => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName === "local" && (SECURITY_VAULT_KEY in changes || SYNC_FAMILY_MEMBERSHIP_KEY in changes)) {
      listener()
      return
    }
    if (areaName === "session" && SECURITY_UNLOCKED_KEY in changes) {
      listener()
    }
  }
  chrome.storage.onChanged.addListener(handler)
  return () => {
    chrome.storage.onChanged.removeListener(handler)
  }
}
