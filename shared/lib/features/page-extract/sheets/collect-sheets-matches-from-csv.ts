/**
 * EN: Scan Sheets CSV cells for a needle; produce SearchPageMatch rows with A1 cellRef.
 * JA: Sheets CSV のセルを needle 走査し、A1 cellRef 付き SearchPageMatch を返す。
 */

import { clipUtf8, utf8ByteLength } from "../../format/utf8-text.ts"
import type { SearchPageMatch } from "../../side-picker/model/picker-entry.ts"
import { matchesNeedle } from "../../search/matcher.ts"
import { excerptAroundNeedle } from "../../search/search-picker-excerpt.ts"
import { cellRefFromIndices } from "./sheets-a1.ts"
import { parseSheetsCsv } from "./parse-sheets-csv.ts"

const SNIPPET_MAX_BYTES = 1500

export type SheetsCsvMatchResult = {
  matches: SearchPageMatch[]
  bodyBytes: number
  truncated: boolean
}

/**
 * EN: Walk cells in row-major order. `maxTextBytes` bounds how many UTF-8 bytes of cell text are scanned
 *     (0 / already-clamped large = no soft truncate beyond absolute CSV length).
 * JA: 行優先でセル走査。`maxTextBytes` は走査するセル文字列の UTF-8 バイト数の上限。
 */
export function collectSheetsMatchesFromCsv(
  csvText: string,
  needleRaw: string,
  maxMatches: number,
  maxTextBytes: number
): SheetsCsvMatchResult {
  const needle = needleRaw.trim()
  if (!needle || maxMatches <= 0) {
    return { matches: [], bodyBytes: 0, truncated: false }
  }
  const matchCap = Math.min(Math.floor(maxMatches), 500)
  const textCap =
    Number.isFinite(maxTextBytes) && maxTextBytes > 0 ? Math.floor(maxTextBytes) : Number.POSITIVE_INFINITY

  const rows = parseSheetsCsv(csvText)
  const matches: SearchPageMatch[] = []
  const occurrence = new Map<string, number>()
  let bodyBytes = 0
  let truncated = false
  let globalOccurrence = 0

  for (let r = 0; r < rows.length; r += 1) {
    const cols = rows[r]!
    for (let c = 0; c < cols.length; c += 1) {
      const value = cols[c] ?? ""
      if (!value) {
        continue
      }
      if (bodyBytes >= textCap) {
        truncated = true
        return { matches, bodyBytes, truncated }
      }
      const remaining = textCap - bodyBytes
      const scanned = remaining > 0 ? clipUtf8(value, remaining) : ""
      bodyBytes += utf8ByteLength(scanned)
      if (scanned.length < value.length) {
        truncated = true
      }
      if (!matchesNeedle(scanned, needle)) {
        if (truncated) {
          return { matches, bodyBytes, truncated }
        }
        continue
      }
      if (matches.length >= matchCap) {
        truncated = true
        return { matches, bodyBytes, truncated }
      }
      const cellRef = cellRefFromIndices(c, r + 1)
      const excerpt = excerptAroundNeedle(scanned, needle)
      const snippet = clipUtf8(`${cellRef}: ${excerpt.trim()}`, SNIPPET_MAX_BYTES)
      const key = snippet.toLowerCase()
      const occ = occurrence.get(key) ?? 0
      occurrence.set(key, occ + 1)
      matches.push({
        lineNo: r + 1,
        snippet,
        occurrence: occ,
        globalOccurrence,
        cellRef
      })
      globalOccurrence += 1
      if (truncated) {
        return { matches, bodyBytes, truncated }
      }
    }
  }

  return { matches, bodyBytes, truncated }
}

/**
 * EN: Flatten non-empty cells to preview lines (`A1: value`) for empty-pattern page scan.
 * JA: 空パターン用に非空セルを `A1: value` 行へ平坦化。
 */
export function sheetsCsvPreviewLines(csvText: string, maxLines: number, maxTextBytes: number): {
  lines: string[]
  bodyBytes: number
  truncated: boolean
} {
  const lineCap = Math.max(0, Math.floor(maxLines))
  const textCap =
    Number.isFinite(maxTextBytes) && maxTextBytes > 0 ? Math.floor(maxTextBytes) : Number.POSITIVE_INFINITY
  const rows = parseSheetsCsv(csvText)
  const lines: string[] = []
  let bodyBytes = 0
  let truncated = false

  for (let r = 0; r < rows.length; r += 1) {
    const cols = rows[r]!
    for (let c = 0; c < cols.length; c += 1) {
      const value = (cols[c] ?? "").trim()
      if (!value) {
        continue
      }
      if (bodyBytes >= textCap || lines.length >= lineCap) {
        truncated = true
        return { lines, bodyBytes, truncated }
      }
      const cellRef = cellRefFromIndices(c, r + 1)
      const line = clipUtf8(`${cellRef}: ${value}`, SNIPPET_MAX_BYTES)
      bodyBytes += utf8ByteLength(value)
      lines.push(line)
    }
  }
  return { lines, bodyBytes, truncated }
}
