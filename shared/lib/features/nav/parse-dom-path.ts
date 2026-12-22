/**
 * EN: Parse dotted DOM path tokens (`0.1.2`, shadow/iframe markers as negative ints).
 * JA: ドット区切り DOM path（shadow／iframe マーカーは負の整数）。
 */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
const MAX_SEGMENTS = 128
const MAX_PATH_BYTES = 512

export function parseDomPathToken(raw: string): number[] | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || exceedsUtf8Bytes(trimmed, MAX_PATH_BYTES)) {
    return null
  }
  const parts = trimmed.split(".")
  if (parts.length === 0 || parts.length > MAX_SEGMENTS) {
    return null
  }
  const out: number[] = []
  for (const part of parts) {
    if (part.length === 0) {
      return null
    }
    const n = Number(part)
    if (!Number.isInteger(n)) {
      return null
    }
    out.push(n)
  }
  return out
}
