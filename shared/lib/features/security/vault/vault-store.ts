/**
 * EN: Vault persistence (todo §36). The sealed document lives in `chrome.storage.local`; the
 *     unlocked keys and the approval session live only in `chrome.storage.session` (trusted
 *     contexts, cleared when the browser session ends).
 * JA: 金庫の保存（todo §36）。封印済み文書は `chrome.storage.local`、解錠中の鍵と承認セッションは
 *     `chrome.storage.session` のみ（信頼済みコンテキスト専用 · ブラウザ終了で消える）。
 */

import {
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY
} from "../../extension-storage/keys.ts"
import {
  deriveVaultStatus,
  parseUnlockedState,
  parseVaultRecord,
  type UnlockedState,
  type VaultRecord,
  type VaultStatus
} from "./vault-types.ts"

function sessionArea(): chrome.storage.StorageArea | null {
  return chrome.storage?.session ?? null
}

export async function loadVaultRecord(): Promise<VaultRecord | null> {
  const stored = await chrome.storage.local.get(SECURITY_VAULT_KEY)
  return parseVaultRecord(stored[SECURITY_VAULT_KEY])
}

export async function saveVaultRecord(record: VaultRecord): Promise<void> {
  await chrome.storage.local.set({ [SECURITY_VAULT_KEY]: record })
}

export async function loadUnlockedState(): Promise<UnlockedState | null> {
  const area = sessionArea()
  if (area === null) {
    return null
  }
  const stored = await area.get(SECURITY_UNLOCKED_KEY)
  return parseUnlockedState(stored[SECURITY_UNLOCKED_KEY])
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
 * EN: Unlocked state only when it belongs to the stored current-generation vault; otherwise null.
 * JA: 保存済みの現行世代の金庫に属する解錠状態だけを返す。それ以外は null。
 */
export async function loadTrustedUnlockedState(): Promise<UnlockedState | null> {
  const [legacy, record, unlocked] = await Promise.all([
    hasLegacyMembership(),
    loadVaultRecord(),
    loadUnlockedState()
  ])
  const status = deriveVaultStatus(legacy, record, unlocked)
  if (status.kind !== "unlocked") {
    return null
  }
  return unlocked
}

export async function loadVaultStatus(): Promise<VaultStatus> {
  const [legacy, record, unlocked] = await Promise.all([
    hasLegacyMembership(),
    loadVaultRecord(),
    loadUnlockedState()
  ])
  return deriveVaultStatus(legacy, record, unlocked)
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
