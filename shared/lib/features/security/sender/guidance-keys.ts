/**
 * EN: Closed map from receiver §35 detail tokens to sender guidance i18n keys (mirrors the CLI
 *     `hold_view.rs`). Unknown details return `null` and keep their existing display.
 * JA: 受信側 §35 の detail トークン → 送信側の案内 i18n キー（CLI `hold_view.rs` と同じ対応）。
 */

import type { SecurityMessageKey } from "../../setting/i18n/ns/security"

const GUIDANCE_KEYS: ReadonlyArray<readonly [string, SecurityMessageKey]> = [
  ["hold_denied", "security.sender.holdDenied"],
  ["hold_expired", "security.sender.holdExpired"],
  ["hold_rejected", "security.sender.holdRejected"],
  ["security_invalid_reason", "security.sender.invalidReason"],
  ["peer_grant_denied:dom", "security.sender.peerGrantDenied.dom"],
  ["peer_grant_denied:capture", "security.sender.peerGrantDenied.capture"],
  ["security_unknown_request", "security.sender.unknownRequest"],
  ["security_invalid_request", "security.sender.unknownRequest"]
]

export function securityGuidanceKey(detail: string | null | undefined): SecurityMessageKey | null {
  if (typeof detail !== "string") {
    return null
  }
  const trimmed = detail.trim()
  for (const [token, key] of GUIDANCE_KEYS) {
    if (token === trimmed) {
      return key
    }
  }
  return null
}

/** EN: Log token carrying `deviceId|detail` for `expandSyncLogToken`. */
export const SECURITY_GUIDANCE_TOKEN_PREFIX = "security.guidance:"

/** EN: Extra log token for a §35 failure detail, or `null` when the detail is not a §35 token. */
export function securityGuidanceToken(deviceId: string, detail: string | null | undefined): string | null {
  if (securityGuidanceKey(detail) === null || typeof detail !== "string") {
    return null
  }
  const safeDevice = deviceId.replace(/\|/g, "")
  return `${SECURITY_GUIDANCE_TOKEN_PREFIX}${safeDevice}|${detail.trim()}`
}
