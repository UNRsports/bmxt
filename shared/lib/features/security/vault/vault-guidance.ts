/**
 * EN: Closed log tokens for vault guidance in sync / command output (todo §36), expanded by
 *     `expandSecurityGuidanceToken`.
 * JA: 同期 · コマンド出力での金庫の案内トークン（todo §36）。`expandSecurityGuidanceToken` で展開する。
 */

import type { SecurityMessageKey } from "../../setting/i18n/ns/security"
import type { VaultStatus } from "./vault-types.ts"

export const VAULT_GUIDANCE_TOKEN_PREFIX = "security.vault:"

export const VAULT_GUIDANCE_CODES = [
  "legacy",
  "none",
  "newer",
  "locked",
  "passwordNeeded",
  "legacyInvite",
  "invalidInvite",
  "olderInvite",
  "newerInvite",
  "sessionRequired"
] as const

export type VaultGuidanceCode = (typeof VAULT_GUIDANCE_CODES)[number]

const GUIDANCE_KEYS: Record<VaultGuidanceCode, SecurityMessageKey> = {
  legacy: "security.vault.guidance.legacy",
  none: "security.vault.guidance.none",
  newer: "security.vault.guidance.newer",
  locked: "security.vault.guidance.locked",
  passwordNeeded: "security.vault.guidance.passwordNeeded",
  legacyInvite: "security.vault.inviteLegacy",
  invalidInvite: "security.vault.inviteInvalid",
  olderInvite: "security.vault.guidance.olderInvite",
  newerInvite: "security.vault.guidance.newerInvite",
  sessionRequired: "security.vault.guidance.sessionRequired"
}

export function vaultGuidanceToken(code: VaultGuidanceCode): string {
  return `${VAULT_GUIDANCE_TOKEN_PREFIX}${code}`
}

/** EN: Guidance for a status that blocks sync, or null when unlocked. */
export function vaultStatusGuidanceCode(status: VaultStatus): VaultGuidanceCode | null {
  if (status.kind === "unlocked") {
    return null
  }
  return status.kind
}

export function vaultGuidanceKey(token: string): SecurityMessageKey | null {
  if (!token.startsWith(VAULT_GUIDANCE_TOKEN_PREFIX)) {
    return null
  }
  const code = token.slice(VAULT_GUIDANCE_TOKEN_PREFIX.length)
  for (const known of VAULT_GUIDANCE_CODES) {
    if (known === code) {
      return GUIDANCE_KEYS[known]
    }
  }
  return null
}
