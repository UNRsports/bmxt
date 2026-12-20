/**
 * EN: Vault error → security message key (todo §36 / §37). Pure (type-only imports).
 * JA: 金庫のエラーから security の文言キーを選ぶ（todo §36 / §37）。純粋関数（型のみ import）。
 */

import type { SecurityMessageKey } from "../../setting/i18n/ns/security"
import type { VaultActionError } from "./vault-actions.ts"

export type VaultErrorMessage = {
  key: SecurityMessageKey
  params: Record<string, string>
}

const ERROR_KEYS: Partial<Record<VaultActionError | "no_pending", SecurityMessageKey>> = {
  crypto: "security.vault.wrongPassword",
  legacy_invite: "security.vault.inviteLegacy",
  invalid_invite: "security.vault.inviteInvalid",
  invalid_document: "security.vault.invalidDocument",
  password_too_short: "security.vault.password.password_too_short",
  password_too_long: "security.vault.password.password_too_long",
  password_too_long_input: "security.vault.password.password_too_long",
  password_control_char: "security.vault.password.password_control_char",
  legacy_pending: "security.vault.error.legacy_pending",
  no_vault: "security.vault.error.no_vault",
  vault_exists: "security.vault.error.vault_exists",
  locked: "security.vault.error.locked",
  session_unavailable: "security.vault.error.session_unavailable",
  no_pending: "security.vault.error.no_pending",
  newer_vault: "security.vault.guidance.newer",
  newer_generation: "security.vault.guidance.newerInvite"
}

export function vaultErrorMessage(
  error: VaultActionError | "no_pending",
  keyGen?: number
): VaultErrorMessage {
  if (error === "older_generation") {
    return { key: "security.vault.olderGeneration", params: { found: String(keyGen ?? 1) } }
  }
  const key = ERROR_KEYS[error]
  if (key !== undefined) {
    return { key, params: {} }
  }
  return { key: "security.vault.error.generic", params: { code: error } }
}

/** EN: Errors that mean "type the password again" rather than "stop". */
export function isRetryablePasswordError(error: VaultActionError | "no_pending"): boolean {
  return (
    error === "crypto" ||
    error === "password_too_short" ||
    error === "password_too_long" ||
    error === "password_too_long_input" ||
    error === "password_control_char"
  )
}
