import securityMessages from "../namespaces/security.json"
import { createNamespaceTranslator } from "../namespace-translator"

export type SecurityMessageKey = keyof typeof securityMessages

const { t: tSecurity } = createNamespaceTranslator(securityMessages)

export { tSecurity }
