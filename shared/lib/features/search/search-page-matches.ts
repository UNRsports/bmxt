import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import type { SearchPageMatch } from "../side-picker/model/picker-entry"
import { findRawNeedleInHaystack, innerTextLinesFromBodyText } from "../page-dom/needle-occurrence"
import { MAX_MATCHES_PER_TAB } from "./limits.ts"
import { matchesNeedle } from "./matcher"
import { excerptAroundNeedle } from "./search-picker-excerpt"

/** EN: UTF-8 bytes on each side of the hit. */
const BODY_SNIPPET_CONTEXT_BYTES = 288
const LINE_HIT_SNIPPET_CONTEXT = 48

function snippetForLineNeedleHit(line: string, needle: string, from: number): string {
  const hit = findRawNeedleInHaystack(line, needle, from)
  if (!hit) {
    const trimmed = clipUtf8(line.trim(), 1500)
    return trimmed + (exceedsUtf8Bytes(line, 1500) ? "…" : "")
  }
  const start = Math.max(0, hit.index - LINE_HIT_SNIPPET_CONTEXT)
  const end = Math.min(line.length, hit.index + hit.length + LINE_HIT_SNIPPET_CONTEXT)
  let excerpt = line.slice(start, end).trim()
  if (start > 0) {
    excerpt = `…${excerpt}`
  }
  if (end < line.length) {
    excerpt = `${excerpt}…`
  }
  return clipUtf8(excerpt, 1500)
}

function pushLineMatch(
  matches: SearchPageMatch[],
  occurrence: Map<string, number>,
  lineNo: number,
  snippet: string,
  globalOccurrence: number
): void {
  const trimmed = snippet.trim()
  if (!trimmed) {
    return
  }
  const key = trimmed.toLowerCase()
  const occ = occurrence.get(key) ?? 0
  occurrence.set(key, occ + 1)
  matches.push({
    lineNo,
    snippet: trimmed,
    occurrence: occ,
    globalOccurrence
  })
}

/**
 * EN: Collect tab-title and body line hits for one open tab.
 * JA: 1 タブ分のタイトル／本文ヒットを集める。
 */
export function collectPageMatchesForTab(
  title: string,
  text: string | null,
  pattern: string
): SearchPageMatch[] {
  const needle = pattern.trim()
  if (!needle) {
    return []
  }

  const matches: SearchPageMatch[] = []
  const occurrence = new Map<string, number>()
  let nextGlobalOccurrence = 0

  const bodyLines = text !== null ? innerTextLinesFromBodyText(text) : []

  // EN: Title is not a body Range — keep body globalOccurrence 0-based for in-page scroll.
  // JA: タイトルは body Range ではない。ページ内スクロール用に body の globalOccurrence を 0 始まりに保つ。
  if (title.trim().length > 0 && matchesNeedle(title, needle)) {
    const trimmedTitle = title.trim()
    const key = trimmedTitle.toLowerCase()
    const occ = occurrence.get(key) ?? 0
    occurrence.set(key, occ + 1)
    matches.push({
      lineNo: 0,
      snippet: trimmedTitle,
      occurrence: occ
    })
  }

  if (text !== null && matchesNeedle(text, needle)) {
    let lineNo = 0
    outer: for (const line of bodyLines) {
      if (matches.length >= MAX_MATCHES_PER_TAB) {
        break
      }
      lineNo += 1
      if (!matchesNeedle(line, needle)) {
        continue
      }
      let from = 0
      let hitOnLine = 0
      while (from < line.length) {
        if (matches.length >= MAX_MATCHES_PER_TAB) {
          break outer
        }
        const hit = findRawNeedleInHaystack(line, needle, from)
        if (!hit) {
          break
        }
        const snippet =
          hitOnLine === 0 && !line.includes("\n")
            ? `${clipUtf8(line.trim(), 1500)}${exceedsUtf8Bytes(line, 1500) ? "…" : ""}`
            : snippetForLineNeedleHit(line, needle, from)
        pushLineMatch(matches, occurrence, lineNo, snippet, nextGlobalOccurrence)
        nextGlobalOccurrence += 1
        hitOnLine += 1
        from = hit.index + Math.max(1, hit.length)
      }
    }

    const bodyLineCount = matches.filter((m) => m.lineNo > 0).length
    if (bodyLineCount === 0 && matches.length < MAX_MATCHES_PER_TAB) {
      const snippet = excerptAroundNeedle(text, needle, BODY_SNIPPET_CONTEXT_BYTES)
      if (snippet.trim().length > 0) {
        pushLineMatch(matches, occurrence, 1, snippet, nextGlobalOccurrence)
      }
    }
  }

  return matches
}
