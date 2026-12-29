import { clipUtf8 } from "../../format/utf8-text.ts"
import type { SearchPageMatch } from "../../side-picker/model/picker-entry"
import { ensureTransferCore, searchMatchLimit } from "../../file-transfer/file-transfer-core.ts"
import { isTransferCancelledError, type TransferScope } from "../../file-transfer/transfer-scope.ts"
import { stripSnapshotFrontmatter } from "../../snapshot/snapshot-markdown"
import { listSnapshotSourcesForSearch } from "../../snapshot/snapshot-storage"
import { pollSearchCancel, type SearchShouldCancel } from "../cooperative-cancel"
import { linesForSearchElement, matchesNeedle } from "../index"

const SNIPPET_MAX_BYTES = 1500
/** EN: Large snapshots have many lines; yield by time rather than by line count. */
const YIELD_EVERY_MS = 30

function lineMatches(pattern: string, line: string, matchAll: boolean): boolean {
  if (matchAll) {
    return line.trim().length > 0
  }
  return matchesNeedle(line, pattern)
}

function* linesOf(text: string): Generator<string> {
  let start = 0
  while (start <= text.length) {
    const end = text.indexOf("\n", start)
    if (end < 0) {
      yield text.slice(start)
      return
    }
    const stop = end > start && text.charCodeAt(end - 1) === 13 ? end - 1 : end
    yield text.slice(start, stop)
    start = end + 1
  }
}

async function buildSnapshotMatches(
  markdown: string,
  pattern: string,
  matchAll: boolean,
  limit: number,
  shouldCancel?: SearchShouldCancel
): Promise<SearchPageMatch[] | null> {
  const matches: SearchPageMatch[] = []
  let lineNo = 0
  let lastYield = Date.now()
  for (const line of linesOf(stripSnapshotFrontmatter(markdown))) {
    lineNo += 1
    if (lineNo % 1024 === 0 && Date.now() - lastYield >= YIELD_EVERY_MS) {
      if (await pollSearchCancel(shouldCancel, 1, 1)) {
        return null
      }
      lastYield = Date.now()
    }
    if (!lineMatches(pattern, line, matchAll)) {
      continue
    }
    const snippet = clipUtf8(line.trim(), SNIPPET_MAX_BYTES)
    if (!matchAll && snippet.length === 0) {
      continue
    }
    matches.push({
      lineNo,
      snippet: snippet.length > 0 ? snippet : "(blank line)",
      occurrence: 0
    })
    if (matches.length >= limit) {
      break
    }
  }
  return matches
}

async function readSource(read: () => Promise<string | null>): Promise<string | null> {
  try {
    return await read()
  } catch (error) {
    if (isTransferCancelledError(error)) {
      throw error
    }
    console.warn("[bmxt-snapshot-search] could not read a snapshot:", error)
    return null
  }
}

/** EN: Search saved Markdown snapshots. Local UI search also reads CLI bridge copies. */
export async function searchSnapshotLines(
  pattern: string,
  shouldCancel?: SearchShouldCancel,
  options?: { includeCliBridge?: boolean; scope?: TransferScope }
): Promise<string[]> {
  if (shouldCancel?.()) {
    return []
  }
  await ensureTransferCore()
  const docs = await listSnapshotSourcesForSearch({
    includeCliBridge: options?.includeCliBridge === true,
    scope: options?.scope
  })
  if (shouldCancel?.()) {
    return []
  }
  const matchAll = !pattern.trim()
  const limitReply = searchMatchLimit(matchAll)
  if (limitReply.ok === false) {
    throw new Error(limitReply.detail)
  }
  const limit = limitReply.value.limit
  const matches: string[] = []
  let hitCount = 0

  for (let docIndex = 0; docIndex < docs.length; docIndex += 1) {
    if (await pollSearchCancel(shouldCancel, docIndex)) {
      return []
    }
    const doc = docs[docIndex]!
    const markdown = await readSource(doc.read)
    if (markdown === null) {
      continue
    }
    const lineHits = await buildSnapshotMatches(markdown, pattern, matchAll, limit, shouldCancel)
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
      const preview: string[] = []
      for (const line of linesOf(markdown)) {
        const trimmed = line.trim()
        if (trimmed.length > 0) {
          preview.push(trimmed)
        }
        if (preview.length >= limit) {
          break
        }
      }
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
