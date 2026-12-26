import { clipUtf8 } from "../../format/utf8-text.ts"
import type { SearchPageMatch } from "../../side-picker/model/picker-entry"
import { snapshotMarkdownBodyLines } from "../../snapshot/snapshot-markdown"
import { listSnapshotDocumentsForSearch } from "../../snapshot/snapshot-storage"
import { pollSearchCancel, type SearchShouldCancel } from "../cooperative-cancel"
import { linesForSearchElement, matchesNeedle } from "../index"

const SNIPPET_MAX_BYTES = 1500

function lineMatches(pattern: string, line: string, matchAll: boolean): boolean {
  if (matchAll) {
    return line.trim().length > 0
  }
  return matchesNeedle(line, pattern)
}

async function buildSnapshotMatches(
  markdown: string,
  pattern: string,
  matchAll: boolean,
  shouldCancel?: SearchShouldCancel
): Promise<SearchPageMatch[] | null> {
  const lines = snapshotMarkdownBodyLines(markdown)
  const matches: SearchPageMatch[] = []
  for (let i = 0; i < lines.length; i += 1) {
    if (await pollSearchCancel(shouldCancel, i)) {
      return null
    }
    const line = lines[i] ?? ""
    if (!lineMatches(pattern, line, matchAll)) {
      continue
    }
    const snippet = clipUtf8(line.trim(), SNIPPET_MAX_BYTES)
    if (!matchAll && snippet.length === 0) {
      continue
    }
    matches.push({
      lineNo: i + 1,
      snippet: snippet.length > 0 ? snippet : "(blank line)",
      occurrence: 0
    })
  }
  return matches
}

/** EN: Search saved Markdown snapshots. Local UI search also reads CLI bridge copies. */
export async function searchSnapshotLines(
  pattern: string,
  shouldCancel?: SearchShouldCancel,
  options?: { includeCliBridge?: boolean }
): Promise<string[]> {
  if (shouldCancel?.()) {
    return []
  }
  const docs = await listSnapshotDocumentsForSearch({
    includeCliBridge: options?.includeCliBridge === true
  })
  if (shouldCancel?.()) {
    return []
  }
  const matchAll = !pattern.trim()
  const matches: string[] = []
  let hitCount = 0

  for (let docIndex = 0; docIndex < docs.length; docIndex += 1) {
    if (await pollSearchCancel(shouldCancel, docIndex)) {
      return []
    }
    const doc = docs[docIndex]!
    const lineHits = await buildSnapshotMatches(doc.markdown, pattern, matchAll, shouldCancel)
    if (lineHits === null) {
      return []
    }
    if (!matchAll && lineHits.length === 0) {
      const blob = `${doc.meta.title} ${doc.meta.url} ${doc.path}`
      if (!matchesNeedle(blob, pattern)) {
        continue
      }
      hitCount += 1
      matches.push(
        ...linesForSearchElement("snapshot", {
          title: doc.meta.title || "(no title)",
          path: doc.path,
          store: doc.store,
          url: doc.meta.url || "(no url)"
        })
      )
      continue
    }
    if (matchAll && lineHits.length === 0) {
      const preview = doc.markdown
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 3)
      const fallback =
        preview.length > 0
          ? preview.map((pl, idx) => ({
              lineNo: idx + 1,
              snippet: clipUtf8(pl, SNIPPET_MAX_BYTES),
              occurrence: 0
            }))
          : [{ lineNo: 0, snippet: "(empty snapshot)", occurrence: 0 }]
      hitCount += 1
      const fields: Record<string, string> = {
        title: doc.meta.title || "(no title)",
        path: doc.path,
        store: doc.store,
        url: doc.meta.url || "(no url)"
      }
      const block = linesForSearchElement("snapshot", fields)
      for (const m of fallback) {
        block.splice(block.length - 1, 0, `match: L${m.lineNo}: ${m.snippet}`)
      }
      matches.push(...block)
      continue
    }
    if (lineHits.length === 0) {
      continue
    }
    hitCount += 1
    const fields: Record<string, string> = {
      title: doc.meta.title || "(no title)",
      path: doc.path,
      store: doc.store,
      url: doc.meta.url || "(no url)"
    }
    const block = linesForSearchElement("snapshot", fields)
    for (const m of lineHits) {
      block.splice(block.length - 1, 0, `match: L${m.lineNo}: ${m.snippet}`)
    }
    matches.push(...block)
  }

  if (shouldCancel?.()) {
    return []
  }
  if (matches.length === 0) {
    return ["(no snapshot matches — pattern is case-insensitive substring, or empty pattern for all)"]
  }
  return [`(${hitCount} snapshot(s))`, ...matches]
}
