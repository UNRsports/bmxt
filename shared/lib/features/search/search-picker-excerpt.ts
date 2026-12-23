/** EN: UTF-8 bytes shown before/after the needle in the `text:` row. */

import { clipUtf8, clipUtf8End, exceedsUtf8Bytes } from "../format/utf8-text.ts"
export const SEARCH_PICKER_TEXT_CONTEXT_BYTES = 144

export type SearchPickerExcerpt = {
  text: string
  /** EN: 0-based needle occurrence index inside `text` to highlight exclusively. */
  highlightOccurrence: number
}

function needleOccurrenceIndex(
  haystack: string,
  needle: string,
  occurrence: number
): number {
  const lower = haystack.toLowerCase()
  const nLower = needle.toLowerCase()
  let searchFrom = 0
  for (let o = 0; o <= occurrence; o++) {
    const idx = lower.indexOf(nLower, searchFrom)
    if (idx < 0) {
      return -1
    }
    if (o === occurrence) {
      return idx
    }
    searchFrom = idx + needle.length
  }
  return -1
}

function countNeedleOccurrencesBefore(
  haystack: string,
  needle: string,
  beforeIndex: number
): number {
  const lower = haystack.toLowerCase()
  const nLower = needle.toLowerCase()
  let searchFrom = 0
  let count = 0
  while (searchFrom < beforeIndex) {
    const idx = lower.indexOf(nLower, searchFrom)
    if (idx < 0 || idx >= beforeIndex) {
      break
    }
    count += 1
    searchFrom = idx + needle.length
  }
  return count
}

/** EN: Start of the text when there is no hit to center on (whole text when short). */
function headExcerpt(trimmed: string, context: number): string {
  if (!exceedsUtf8Bytes(trimmed, context * 2 + 8)) {
    return trimmed
  }
  return `${clipUtf8(trimmed, context * 2)}…`
}

/**
 * EN: Clip page snippet to a window around the case-insensitive needle hit.
 *     `context` is counted in UTF-8 bytes on each side.
 * JA: ページ内スニペットを検索語の前後に切り出す。`context` は片側の UTF-8 バイト数。
 */
export function excerptAroundNeedle(
  text: string,
  needle: string,
  context = SEARCH_PICKER_TEXT_CONTEXT_BYTES,
  occurrence = 0
): string {
  return excerptAroundNeedleWithHighlight(text, needle, context, occurrence).text
}

/**
 * EN: Like `excerptAroundNeedle`, plus which occurrence inside the excerpt is the active hit.
 * JA: 切り出しテキストと、その中で強調すべき needle 出現インデックスを返す。
 */
export function excerptAroundNeedleWithHighlight(
  text: string,
  needle: string,
  context = SEARCH_PICKER_TEXT_CONTEXT_BYTES,
  occurrence = 0
): SearchPickerExcerpt {
  const trimmed = text.trim()
  if (!trimmed) {
    return { text: "", highlightOccurrence: 0 }
  }
  const n = needle.trim()
  if (!n) {
    return { text: headExcerpt(trimmed, context), highlightOccurrence: 0 }
  }
  const idx = needleOccurrenceIndex(trimmed, n, occurrence)
  if (idx < 0) {
    return { text: headExcerpt(trimmed, context), highlightOccurrence: 0 }
  }
  const before = trimmed.slice(0, idx)
  const hit = trimmed.slice(idx, idx + n.length)
  const after = trimmed.slice(idx + n.length)
  const head = clipUtf8End(before, context)
  const tail = clipUtf8(after, context)
  const prefix = head.length < before.length ? "…" : ""
  const suffix = tail.length < after.length ? "…" : ""
  const excerpt = `${prefix}${head}${hit}${tail}${suffix}`
  const offsetInExcerpt = prefix.length + head.length
  const highlightOccurrence = countNeedleOccurrencesBefore(excerpt, n, offsetInExcerpt)
  return { text: excerpt, highlightOccurrence }
}
