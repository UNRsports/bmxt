import securityMessages from "../namespaces/security.json"
import { createNamespaceTranslator } from "../namespace-translator"

export type SecurityMessageKey = keyof typeof securityMessages

const { t: tSecurity } = createNamespaceTranslator(securityMessages)

export { tSecurity }

/** EN: True for keys of `security.json` (own keys only), e.g. keys chosen by Rust at run time. */
export function isSecurityMessageKey(key: string): key is SecurityMessageKey {
  return Object.hasOwn(securityMessages, key)
}
