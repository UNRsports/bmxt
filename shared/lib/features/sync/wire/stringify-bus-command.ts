/**
 * EN: BMXT-WIRE/2 outbound serialization. Every string is made well-formed first (§3): a lone
 *     surrogate would be written as `\udXXX`, which the Rust reader rejects (dropping the frame).
 * JA: BMXT-WIRE/2 の送信用の直列化。文字列はすべて先に正しい形にする（§3）。対になっていない
 *     サロゲートは `\udXXX` と書かれ、Rust 側がフレームごと拒否するため。
 */

import { toWellFormedText } from "../../format/utf8-text.ts"

export function stringifyBusCommand(command: unknown): string {
  return JSON.stringify(command, (_key: string, value: unknown): unknown => {
    if (typeof value === "string") {
      return toWellFormedText(value)
    }
    return value
  })
}
