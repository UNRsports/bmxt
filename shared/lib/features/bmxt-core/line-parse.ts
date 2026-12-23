export { stripInvisibleFormatChars } from "../format/normalize-for-match.ts"

import { stripInvisibleFormatChars } from "../format/normalize-for-match.ts"
import { containsUrlControlChar } from "../url/parse-open-http-url.ts"

export function tokenize(line: string): string[] {
  return line
    .trim()
    .split(/\s+/)
    .map((w) => stripInvisibleFormatChars(w.trim()))
    .filter((s) => s.length > 0)
}

function isEscapableOutsideQuotes(ch: string): boolean {
  return ch === "'" || ch === '"' || ch === "\\" || /\s/.test(ch)
}

/**
 * EN: Split on whitespace outside quotes and remove quoting (mirrors Rust `split_shell_words` values).
 *     `'…'` is literal; `"…"` honors `\"` / `\\`; outside quotes `\` escapes `'` `"` `\` and whitespace.
 *     An unclosed quote is kept as a literal character.
 * JA: クォート外の空白で分割しクォートを外す（Rust `split_shell_words` の value 相当）。
 *     閉じていないクォートは文字どおり扱う。
 */
export function splitShellWords(line: string): string[] {
  const chars = Array.from(line)
  const words: string[] = []
  let value = ""
  let inWord = false
  let i = 0

  while (i < chars.length) {
    const ch = chars[i]!
    if (/\s/.test(ch)) {
      if (inWord) {
        words.push(value)
        value = ""
        inWord = false
      }
      i += 1
      continue
    }
    inWord = true

    if (ch === "'") {
      const end = chars.indexOf("'", i + 1)
      if (end >= 0) {
        value += chars.slice(i + 1, end).join("")
        i = end + 1
        continue
      }
      value += ch
      i += 1
      continue
    }

    if (ch === '"') {
      let end = -1
      let j = i + 1
      while (j < chars.length) {
        if (chars[j] === "\\" && j + 1 < chars.length) {
          j += 2
          continue
        }
        if (chars[j] === '"') {
          end = j
          break
        }
        j += 1
      }
      if (end >= 0) {
        let k = i + 1
        while (k < end) {
          const inner = chars[k]!
          const next = chars[k + 1]
          if (inner === "\\" && k + 1 < end && (next === '"' || next === "\\")) {
            value += next
            k += 2
            continue
          }
          value += inner
          k += 1
        }
        i = end + 1
        continue
      }
      value += ch
      i += 1
      continue
    }

    const following = chars[i + 1]
    if (ch === "\\" && following !== undefined && isEscapableOutsideQuotes(following)) {
      value += following
      i += 2
      continue
    }

    value += ch
    i += 1
  }

  if (inWord) {
    words.push(value)
  }
  return words
}

/**
 * EN: Strip one matching pair of surrounding `'…'` / `"…"` (legacy titles saved with quotes).
 * JA: 前後の対になった `'…'` / `"…"` を 1 組だけ除去する（クォート付きで保存された旧タイトル用）。
 */
export function stripWrappingQuotes(text: string): string {
  const trimmed = text.trim()
  const chars = Array.from(trimmed)
  if (chars.length >= 2) {
    const first = chars[0]
    const last = chars[chars.length - 1]
    if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
      return chars.slice(1, -1).join("").trim()
    }
  }
  return trimmed
}

/** EN: http(s) URL tokens only; control characters rejected (same rule as bmxt-core). */
export function parseHttpUrlCandidate(inner: string): string | null {
  const t = inner.trim()
  if (!t || /\s/.test(t) || containsUrlControlChar(t)) {
    return null
  }
  const lower = t.toLowerCase()
  if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
    return null
  }
  return t
}
