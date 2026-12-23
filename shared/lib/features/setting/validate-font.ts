/** EN: Same as Rust `FONT_FAMILY_MAX_BYTES` (UTF-8 bytes). */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
const FONT_FAMILY_MAX_BYTES = 600
const FONT_FAMILY_RE = /^[\w \-,'"]+$/

/** EN: Sanitize a CSS font-family stack (ASCII letters, digits, space, comma, hyphen, quotes). */
export function parseFontFamily(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || exceedsUtf8Bytes(trimmed, FONT_FAMILY_MAX_BYTES)) {
    return null
  }
  if (!FONT_FAMILY_RE.test(trimmed)) {
    return null
  }
  return trimmed
}
