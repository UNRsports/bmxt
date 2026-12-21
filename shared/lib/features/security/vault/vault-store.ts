/**
 * EN: Vault persistence (todo §36). The sealed document lives in `chrome.storage.local`; the
 *     unlocked keys and the approval session live only in `chrome.storage.session` (trusted
 *     contexts, cleared when the browser session ends). Interpreting the stored values and the
 *     vault status is Rust (`bmxt_vault::storage_state`, todo §38.G). This file only reads;
 *     every write goes through a vault operation (`vault-io.ts`, todo §38.K-2).
 * JA: 金庫の保存（todo §36）。封印済み文書は `chrome.storage.local`、解錠中の鍵と承認セッションは
 *     `chrome.storage.session` のみ（信頼済みコンテキスト専用 · ブラウザ終了で消える）。保存値の解釈と
 *     状態の判定は Rust（`bmxt_vault::storage_state`、todo §38.G）。ここは読むだけで、書き込みは
 *     すべて金庫の操作（`vault-io.ts`、todo §38.K-2）を通す。
 */

import { ensureBmxtCore, wasmSecurityVaultState } from "../../bmxt-core/wasm-host.ts"
import {
  parseVaultDoc,
  parseVaultKeys,
  VAULT_KEY_GENERATION,
  type UnlockedState,
  type VaultRecord,
  type VaultStatus
} from "./vault-types.ts"
import { readVaultStorage } from "./vault-io.ts"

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

/** EN: One read of the stored values, interpreted by Rust. */
async function loadVaultStorageState(): Promise<VaultStorageState> {
  const stored = await readVaultStorage()
  await ensureBmxtCore()
  let reply: unknown
  try {
    reply = JSON.parse(
      wasmSecurityVaultState(stored.legacyMembership, rawJson(stored.vaultRecord), rawJson(stored.unlocked))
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

export { subscribeVaultChanges } from "./vault-io.ts"
