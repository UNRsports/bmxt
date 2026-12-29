/**
 * EN: Human guidance for §35 failure details on the sending side (approval denied / expired,
 *     grant missing, …). Device labels are passed as i18n params (rendered as text).
 * JA: 送信側での §35 失敗 detail の案内文（拒否 · 時間切れ · 許可なしなど）。
 */

import { tSecurity } from "../../setting/i18n/ns/security.ts"
import type { UiLocale } from "../../setting/locale.ts"
import { vaultGuidanceKey } from "../vault/vault-guidance.ts"
import { SECURITY_GUIDANCE_TOKEN_PREFIX, securityGuidanceKey } from "./guidance-keys.ts"
import { localDeviceId } from "./local-device-id.ts"

export { rememberLocalDeviceId } from "./local-device-id.ts"

export function securityGuidanceText(
  detail: string | null | undefined,
  device: string,
  locale: UiLocale
): string | null {
  const key = securityGuidanceKey(detail)
  if (key === null) {
    return null
  }
  return tSecurity(key, locale, { device, localDevice: localDeviceId() })
}

/**
 * EN: Expand a `security.guidance:<deviceId>|<detail>` or `security.vault:<code>` log token;
 *     `null` for other tokens.
 */
export function expandSecurityGuidanceToken(token: string, locale: UiLocale): string | null {
  const vaultKey = vaultGuidanceKey(token)
  if (vaultKey !== null) {
    return tSecurity(vaultKey, locale)
  }
  if (!token.startsWith(SECURITY_GUIDANCE_TOKEN_PREFIX)) {
    return null
  }
  const rest = token.slice(SECURITY_GUIDANCE_TOKEN_PREFIX.length)
  const split = rest.indexOf("|")
  if (split < 0) {
    return null
  }
  const device = rest.slice(0, split)
  const detail = rest.slice(split + 1)
  return securityGuidanceText(detail, device.length > 0 ? device : "?", locale)
}
