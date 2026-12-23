import cmdMessages from "../namespaces/cmd.json"
import { createNamespaceTranslator } from "../namespace-translator"

export type CmdMessageKey = keyof typeof cmdMessages

const { t: tCmd } = createNamespaceTranslator(cmdMessages)

export { tCmd }

/** EN: True for keys of `cmd.json` (own keys only), e.g. keys chosen by Rust at run time. */
export function isCmdMessageKey(key: string): key is CmdMessageKey {
  return Object.hasOwn(cmdMessages, key)
}
