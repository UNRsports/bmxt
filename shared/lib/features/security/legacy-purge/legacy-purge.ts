/**
 * EN: Pre-§36 data purge for the extension (todo §36). Old plain-text Family keys are not migrated:
 *     after a human confirms in the `password -purge-legacy` dialogue, the Family membership, roster,
 *     grants, discovery cache and `bmxt setup` session are removed. Device id, display name,
 *     UI settings, history and the pre-setup settings backup (no keys) are kept.
 * JA: 拡張の §36 以前のデータの破棄。平文だった Family 鍵は移行しない。`password -purge-legacy` の対話で
 *     人が確認した後に、参加情報 · 名簿 · 許可 · 発見キャッシュ · `bmxt setup` の
 *     セッションを消す。端末 ID · 表示名 · UI 設定 · 履歴 · セットアップ前の設定退避（鍵なし）は残す。
 */

import {
  SECURITY_GRANT_ALERT_KEY,
  SECURITY_PEER_GRANTS_KEY,
  SECURITY_PENDING_JOIN_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SECURITY_WINDOW_GRANTS_KEY,
  SYNC_DISCOVERY_CACHE_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY,
  SYNC_ROSTER_STORAGE_KEY
} from "../../extension-storage/keys.ts"
import { CLI_SETUP_SESSION_KEY } from "../../cli-setup/setup-session-store.ts"
import { loadVaultStatus } from "../vault/vault-store.ts"

/** EN: i18n target ids shown in the warning (`security.legacy.target.<id>`). */
export const LEGACY_PURGE_TARGETS = ["family", "roster", "peerGrants", "windowGrants", "discovery", "setupSession"] as const
export type LegacyPurgeTarget = (typeof LEGACY_PURGE_TARGETS)[number]

/** EN: Kept data shown in the warning (`security.legacy.kept.<id>`). */
export const LEGACY_PURGE_KEPT = ["device", "uiSettings", "history"] as const

const LOCAL_KEYS: readonly string[] = [
  SYNC_FAMILY_MEMBERSHIP_KEY,
  SYNC_ROSTER_STORAGE_KEY,
  SECURITY_PEER_GRANTS_KEY,
  SYNC_DISCOVERY_CACHE_KEY,
  SECURITY_VAULT_KEY
]

const SESSION_KEYS: readonly string[] = [
  SECURITY_WINDOW_GRANTS_KEY,
  CLI_SETUP_SESSION_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_PENDING_JOIN_KEY,
  SECURITY_GRANT_ALERT_KEY
]

export async function isLegacyPurgePending(): Promise<boolean> {
  const status = await loadVaultStatus()
  return status.kind === "legacy"
}

/**
 * EN: Remove old data. Call only after a trusted human confirmation; refuses when nothing is
 *     pending so a stray call cannot wipe a current-generation vault.
 * JA: 旧データを消す。人の確認の後だけ呼ぶ。旧データが無ければ何もしない（現行の金庫を消さない）。
 */
export async function purgeLegacyData(): Promise<boolean> {
  if (!(await isLegacyPurgePending())) {
    return false
  }
  await removeSecurityData()
  return true
}

/** EN: i18n target ids for `password -reset` (`security.password.reset.target.<id>`). */
export const SECURITY_RESET_TARGETS = [
  "vault",
  "family",
  "roster",
  "peerGrants",
  "windowGrants",
  "discovery",
  "setupSession",
  "pendingJoin"
] as const

/**
 * EN: Forgotten-password reset (todo §37): remove the vault, Family membership, roster, grants,
 *     discovery cache, setup session and pending join, whatever their generation. Call only after
 *     a trusted human typed the confirmation word in the `password -reset` dialogue.
 * JA: パスワードを忘れたときのリセット（todo §37）。世代を問わず金庫 · Family の参加情報 · 名簿 · 許可 ·
 *     発見キャッシュ · セットアップのセッション · 参加待ちを消す。`password -reset` の対話で人が確認語を
 *     入力した後だけ呼ぶ。
 */
export async function resetSecurityData(): Promise<void> {
  await removeSecurityData()
}

async function removeSecurityData(): Promise<void> {
  await chrome.storage.local.remove([...LOCAL_KEYS])
  const session = chrome.storage?.session
  if (session !== undefined) {
    await session.remove([...SESSION_KEYS])
  }
}
