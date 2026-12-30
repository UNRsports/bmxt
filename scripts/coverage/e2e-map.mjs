/**
 * EN: Map Chrome precise-coverage ranges back to original TypeScript lines through source maps,
 *     then merge those hits into a unit LCOV record.
 * JA: Chrome の precise coverage の範囲をソースマップで元の TypeScript の行へ戻し、
 *     unit の LCOV 記録へ実行行を足す。
 */

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function decodeVlq(segment, index) {
  let result = 0
  let shift = 0
  let continuation = true
  let cursor = index
  while (continuation) {
    const digit = BASE64.indexOf(segment[cursor] ?? "")
    if (digit < 0) {
      throw new Error("malformed source map segment")
    }
    cursor += 1
    continuation = (digit & 32) !== 0
    result += (digit & 31) << shift
    shift += 5
  }
  const negative = (result & 1) === 1
  result >>= 1
  return { value: negative ? -result : result, index: cursor }
}

/**
 * EN: Decode `mappings` into per generated line lists of
 *     `{ column, sourceIndex, sourceLine }` (0-based).
 */
export function decodeMappings(mappings, sourceCount) {
  const lines = []
  let sourceIndex = 0
  let sourceLine = 0
  let sourceColumn = 0
  for (const lineText of mappings.split(";")) {
    const entries = []
    let column = 0
    if (lineText.length > 0) {
      for (const segment of lineText.split(",")) {
        if (segment.length === 0) {
          continue
        }
        let cursor = 0
        const columnDelta = decodeVlq(segment, cursor)
        column += columnDelta.value
        cursor = columnDelta.index
        if (cursor < segment.length) {
          const sourceDelta = decodeVlq(segment, cursor)
          sourceIndex += sourceDelta.value
          cursor = sourceDelta.index
          const lineDelta = decodeVlq(segment, cursor)
          sourceLine += lineDelta.value
          cursor = lineDelta.index
          const columnSource = decodeVlq(segment, cursor)
          sourceColumn += columnSource.value
          if (sourceIndex < 0 || sourceIndex >= sourceCount) {
            throw new Error("source map points outside its sources")
          }
          entries.push({ column, sourceIndex, sourceLine, sourceColumn })
        }
      }
    }
    lines.push(entries)
  }
  return lines
}

function offsetToLineColumn(source, offset) {
  let line = 0
  let lineStart = 0
  const limit = Math.min(offset, source.length)
  for (let i = 0; i < limit; i += 1) {
    if (source.charCodeAt(i) === 10) {
      line += 1
      lineStart = i + 1
    }
  }
  return { line, column: limit - lineStart }
}

function originalAt(decoded, line, column) {
  const entries = decoded[line]
  if (entries === undefined || entries.length === 0) {
    return null
  }
  let chosen = null
  for (const entry of entries) {
    if (entry.column > column) {
      break
    }
    chosen = entry
  }
  return chosen
}

function addMappedLine(hits, map, mapped) {
  if (mapped === null) {
    return
  }
  const source = map.sources[mapped.sourceIndex]
  if (typeof source !== "string") {
    return
  }
  const set = hits.get(source) ?? new Set()
  set.add(mapped.sourceLine + 1)
  hits.set(source, set)
}

/**
 * EN: Original 1-based lines touched by covered V8 ranges.
 *     A minified line can hold many original lines, so every mapping inside the
 *     covered column span is counted, not only the mapping at the range start.
 * JA: 覆われた V8 範囲が触れた元の行（1 始まり）。minify した 1 行には元の行が
 *     多数入るので、範囲の先頭だけでなく、覆われた列の中の対応をすべて数える。
 *     `map` は解析済みソースマップ。`generated` はビルド後のスクリプト本文。
 */
export function coveredOriginalLines(generated, map, ranges) {
  if (typeof map.mappings !== "string" || !Array.isArray(map.sources)) {
    throw new Error("source map is missing mappings or sources")
  }
  const decoded = decodeMappings(map.mappings, map.sources.length)
  const hits = new Map()
  for (const range of ranges) {
    if (range.count <= 0) {
      continue
    }
    const start = offsetToLineColumn(generated, range.startOffset)
    const end = offsetToLineColumn(generated, Math.max(range.startOffset, range.endOffset - 1))
    for (let line = start.line; line <= end.line; line += 1) {
      const from = line === start.line ? start.column : 0
      const to = line === end.line ? end.column : Number.POSITIVE_INFINITY
      addMappedLine(hits, map, originalAt(decoded, line, from))
      const entries = decoded[line] ?? []
      for (const entry of entries) {
        if (entry.column > from && entry.column <= to) {
          addMappedLine(hits, map, entry)
        }
      }
    }
  }
  return hits
}

/** EN: Resolve a source-map `sources` entry against the map file path, as a repo-relative path. */
export function resolveMapSource(mapPath, source, repoRoot, sourceRoot = "") {
  const raw = source.replace(/^webpack:\/\/[^/]*\//, "")
  const rooted =
    sourceRoot.length === 0
      ? raw
      : sourceRoot.endsWith("/")
        ? `${sourceRoot}${raw}`
        : `${sourceRoot}/${raw}`
  const cleaned = rooted.replace(/^\//, "")
  const base = mapPath.split("/").slice(0, -1)
  const parts = rooted.startsWith("/") ? cleaned.split("/") : [...base, ...cleaned.split("/")]
  const stack = []
  for (const part of parts) {
    if (part === "" || part === ".") {
      continue
    }
    if (part === "..") {
      stack.pop()
      continue
    }
    stack.push(part)
  }
  const absolute = `/${stack.join("/")}`
  const root = repoRoot.endsWith("/") ? repoRoot.slice(0, -1) : repoRoot
  if (absolute === root) {
    return ""
  }
  if (absolute.startsWith(`${root}/`)) {
    return absolute.slice(root.length + 1)
  }
  return stack.join("/")
}

/**
 * EN: Mark `hitLines` (1-based) on a coverage file record. Unknown lines are ignored.
 */
export function applyLineHits(file, hitLines) {
  const uncovered = new Set(file.uncovered)
  let added = 0
  for (const line of hitLines) {
    if (uncovered.delete(line)) {
      added += 1
    }
  }
  file.counts.lines.hit += added
  file.uncovered = [...uncovered].sort((a, b) => a - b)
  return added
}
