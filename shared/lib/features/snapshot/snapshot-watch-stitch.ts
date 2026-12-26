export const SNAPSHOT_WATCH_GAP_LINE = "<!-- bmxt watch gap -->"

export function snapshotWatchArchiveHasGap(text: string): boolean {
  return text.includes(SNAPSHOT_WATCH_GAP_LINE)
}

const MIN_OVERLAP_CHARS = 24
const MIN_SHARED_PREFIX_CHARS = 32
const MAX_OVERLAP_SCAN_CHARS = 12_000
const OVERLAP_SEED_CHARS = 48

type CompactMap = {
  compact: string
  indexMap: number[]
}

export function splitSnapshotWatchLines(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/g, ""))
}

export function compactSnapshotWatchText(text: string): string {
  return compactWithMap(text).compact
}

function compactWithMap(text: string): CompactMap {
  const compactChars: string[] = []
  const indexMap: number[] = []
  let pendingSpaceAt = -1
  const normalized = text.replace(/\r\n/g, "\n")
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i] ?? ""
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\f" || ch === "\r") {
      if (compactChars.length > 0 && pendingSpaceAt < 0) {
        pendingSpaceAt = i
      }
      continue
    }
    if (pendingSpaceAt >= 0) {
      compactChars.push(" ")
      indexMap.push(pendingSpaceAt)
      pendingSpaceAt = -1
    }
    compactChars.push(ch)
    indexMap.push(i)
  }
  return { compact: compactChars.join(""), indexMap }
}

function compactLine(line: string): string {
  return line.replace(/\s+/g, " ").trim()
}

function linesEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  for (let i = 0; i < left.length; i += 1) {
    if (compactLine(left[i] ?? "") !== compactLine(right[i] ?? "")) {
      return false
    }
  }
  return true
}

function containsContiguous(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0) {
    return true
  }
  if (needle.length > haystack.length) {
    return false
  }
  const last = haystack.length - needle.length
  for (let start = 0; start <= last; start += 1) {
    let matched = true
    for (let i = 0; i < needle.length; i += 1) {
      if (compactLine(haystack[start + i] ?? "") !== compactLine(needle[i] ?? "")) {
        matched = false
        break
      }
    }
    if (matched) {
      return true
    }
  }
  return false
}

function overlapLength(leftTail: readonly string[], rightHead: readonly string[]): number {
  const max = Math.min(leftTail.length, rightHead.length)
  for (let size = max; size >= 1; size -= 1) {
    let matched = true
    for (let i = 0; i < size; i += 1) {
      if (compactLine(leftTail[leftTail.length - size + i] ?? "") !== compactLine(rightHead[i] ?? "")) {
        matched = false
        break
      }
    }
    if (matched) {
      return size
    }
  }
  return 0
}

function compactLines(lines: readonly string[]): string[] {
  const out: string[] = []
  for (const line of lines) {
    if (line.length === 0 && out.length > 0 && out[out.length - 1] === "") {
      continue
    }
    out.push(line)
  }
  while (out.length > 0 && out[0] === "") {
    out.shift()
  }
  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop()
  }
  return out
}

function commonPrefixLength(left: string, right: string): number {
  const max = Math.min(left.length, right.length)
  let i = 0
  while (i < max && left[i] === right[i]) {
    i += 1
  }
  return i
}

function longestSuffixPrefix(left: string, right: string): number {
  const leftTail = left.length > MAX_OVERLAP_SCAN_CHARS ? left.slice(-MAX_OVERLAP_SCAN_CHARS) : left
  const rightHead = right.length > MAX_OVERLAP_SCAN_CHARS ? right.slice(0, MAX_OVERLAP_SCAN_CHARS) : right
  const max = Math.min(leftTail.length, rightHead.length)
  if (max < MIN_OVERLAP_CHARS) {
    return 0
  }
  const seedLen = Math.min(OVERLAP_SEED_CHARS, max)
  const seed = rightHead.slice(0, seedLen)
  let from = 0
  while (from <= leftTail.length - seedLen) {
    const at = leftTail.indexOf(seed, from)
    if (at < 0) {
      break
    }
    const candidate = leftTail.length - at
    if (candidate >= MIN_OVERLAP_CHARS && candidate <= rightHead.length) {
      if (leftTail.slice(at) === rightHead.slice(0, candidate)) {
        return candidate
      }
    }
    from = at + 1
  }
  if (leftTail === rightHead.slice(0, leftTail.length) && leftTail.length >= MIN_OVERLAP_CHARS) {
    return leftTail.length
  }
  return 0
}

function originalIndexAfterCompactPrefix(map: CompactMap, compactCount: number, fallback: number): number {
  if (compactCount <= 0) {
    return 0
  }
  if (compactCount >= map.indexMap.length) {
    return fallback
  }
  const last = map.indexMap[compactCount - 1]
  if (last === undefined) {
    return fallback
  }
  return last + 1
}

function mergeByCompactContainment(archiveText: string, fragmentText: string): string | null {
  const archive = compactWithMap(archiveText)
  const fragment = compactWithMap(fragmentText)
  if (fragment.compact.length === 0) {
    return archiveText
  }
  if (archive.compact.length === 0) {
    return fragmentText
  }
  if (archive.compact === fragment.compact) {
    return archiveText
  }
  if (archive.compact.includes(fragment.compact)) {
    return archiveText
  }
  if (fragment.compact.includes(archive.compact)) {
    return fragmentText
  }
  return null
}

function mergeBySharedDocument(archiveText: string, fragmentText: string): string | null {
  const archive = compactSnapshotWatchText(archiveText)
  const fragment = compactSnapshotWatchText(fragmentText)
  const shorter = Math.min(archive.length, fragment.length)
  if (shorter < MIN_SHARED_PREFIX_CHARS) {
    return null
  }
  const prefix = commonPrefixLength(archive, fragment)
  if (prefix < MIN_SHARED_PREFIX_CHARS) {
    return null
  }
  if (prefix * 2 < shorter) {
    return null
  }
  if (fragment.length >= archive.length) {
    return fragmentText
  }
  return archiveText
}

function mergeByCompactOverlap(archiveText: string, fragmentText: string): string | null {
  const archive = compactWithMap(archiveText)
  const fragment = compactWithMap(fragmentText)
  const appendOverlap = longestSuffixPrefix(archive.compact, fragment.compact)
  const prependOverlap = longestSuffixPrefix(fragment.compact, archive.compact)
  if (appendOverlap === 0 && prependOverlap === 0) {
    return null
  }
  if (prependOverlap > appendOverlap) {
    const cut = originalIndexAfterCompactPrefix(
      fragment,
      fragment.compact.length - prependOverlap,
      fragmentText.length
    )
    return `${fragmentText.slice(0, cut)}${archiveText}`
  }
  const cut = originalIndexAfterCompactPrefix(fragment, appendOverlap, 0)
  return `${archiveText}${fragmentText.slice(cut)}`
}

function longestPrefixFoundIn(haystack: string, needle: string): number {
  if (needle.length < MIN_OVERLAP_CHARS || haystack.length < MIN_OVERLAP_CHARS) {
    return 0
  }
  const seedLen = Math.min(OVERLAP_SEED_CHARS, needle.length)
  const seed = needle.slice(0, seedLen)
  let best = 0
  let from = 0
  while (from <= haystack.length - seedLen) {
    const at = haystack.indexOf(seed, from)
    if (at < 0) {
      break
    }
    let matched = seedLen
    while (
      matched < needle.length &&
      at + matched < haystack.length &&
      haystack[at + matched] === needle[matched]
    ) {
      matched += 1
    }
    if (matched > best) {
      best = matched
    }
    from = at + 1
  }
  return best >= MIN_OVERLAP_CHARS ? best : 0
}

function longestSuffixFoundIn(haystack: string, needle: string): number {
  if (needle.length < MIN_OVERLAP_CHARS || haystack.length < MIN_OVERLAP_CHARS) {
    return 0
  }
  const seedLen = Math.min(OVERLAP_SEED_CHARS, needle.length)
  const seed = needle.slice(needle.length - seedLen)
  let best = 0
  let from = 0
  while (from <= haystack.length - seedLen) {
    const at = haystack.indexOf(seed, from)
    if (at < 0) {
      break
    }
    let matched = seedLen
    while (
      matched < needle.length &&
      at - (matched - seedLen) >= 0 &&
      haystack[at - (matched - seedLen)] === needle[needle.length - matched]
    ) {
      matched += 1
    }
    const start = at - (matched - seedLen)
    if (start >= 0 && matched > best) {
      best = matched
    }
    from = at + 1
  }
  return best >= MIN_OVERLAP_CHARS ? best : 0
}

function mergeByInteriorAnchor(archiveText: string, fragmentText: string): string | null {
  const archive = compactWithMap(archiveText)
  const fragment = compactWithMap(fragmentText)
  const prefixMatch = longestPrefixFoundIn(archive.compact, fragment.compact)
  const suffixMatch = longestSuffixFoundIn(archive.compact, fragment.compact)
  if (prefixMatch === 0 && suffixMatch === 0) {
    return null
  }
  if (prefixMatch >= suffixMatch && prefixMatch < fragment.compact.length) {
    const novelCompact = fragment.compact.slice(prefixMatch)
    if (novelCompact.length === 0 || archive.compact.includes(novelCompact)) {
      return archiveText
    }
    const cut = originalIndexAfterCompactPrefix(fragment, prefixMatch, 0)
    const novel = fragmentText.slice(cut).replace(/^\s+/, "")
    if (novel.length === 0) {
      return archiveText
    }
    const joiner = archiveText.endsWith("\n") || novel.startsWith("\n") ? "" : "\n"
    return `${archiveText}${joiner}${novel}`
  }
  if (suffixMatch > 0 && suffixMatch < fragment.compact.length) {
    const novelCompact = fragment.compact.slice(0, fragment.compact.length - suffixMatch)
    if (novelCompact.length === 0 || archive.compact.includes(novelCompact)) {
      return archiveText
    }
    const cut = originalIndexAfterCompactPrefix(
      fragment,
      fragment.compact.length - suffixMatch,
      fragmentText.length
    )
    return `${fragmentText.slice(0, cut)}${archiveText}`
  }
  return archiveText
}

function novelFragmentLines(archiveText: string, fragmentLines: readonly string[]): string[] {
  const hay = compactSnapshotWatchText(archiveText)
  const novel: string[] = []
  for (const line of fragmentLines) {
    const compact = compactLine(line)
    if (compact.length === 0) {
      if (novel.length > 0 && novel[novel.length - 1] !== "") {
        novel.push("")
      }
      continue
    }
    if (compact.length >= 8 && hay.includes(compact)) {
      continue
    }
    novel.push(line)
  }
  while (novel.length > 0 && novel[0] === "") {
    novel.shift()
  }
  while (novel.length > 0 && novel[novel.length - 1] === "") {
    novel.pop()
  }
  return novel
}

function stitchLines(archiveLines: readonly string[], fragmentLines: readonly string[]): string[] | null {
  const archive = compactLines(archiveLines)
  const fragment = compactLines(fragmentLines)
  if (fragment.length === 0) {
    return archive
  }
  if (archive.length === 0) {
    return fragment
  }
  if (containsContiguous(archive, fragment) || linesEqual(archive, fragment)) {
    return archive
  }
  const appendOverlap = overlapLength(archive, fragment)
  const prependOverlap = overlapLength(fragment, archive)
  if (appendOverlap === 0 && prependOverlap === 0) {
    return null
  }
  if (prependOverlap > appendOverlap) {
    return [...fragment.slice(0, fragment.length - prependOverlap), ...archive]
  }
  return [...archive, ...fragment.slice(appendOverlap)]
}

/**
 * EN: Drop repeated gap-separated blocks and near-duplicate later scans.
 * JA: 区切りで並んだ重複ブロックと、ほぼ同じ後続スキャンを落とす。
 */
export function collapseSnapshotWatchDuplicateBlocks(text: string): string {
  const trimmed = text.replace(/\r\n/g, "\n").trim()
  if (trimmed.length === 0) {
    return ""
  }
  if (!trimmed.includes(SNAPSHOT_WATCH_GAP_LINE)) {
    return trimmed
  }
  const parts = trimmed
    .split(SNAPSHOT_WATCH_GAP_LINE)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  if (parts.length === 0) {
    return ""
  }
  const kept: string[] = []
  for (const part of parts) {
    const next = compactSnapshotWatchText(part)
    let absorbed = false
    for (let i = 0; i < kept.length; i += 1) {
      const current = compactSnapshotWatchText(kept[i] ?? "")
      if (current.includes(next)) {
        absorbed = true
        break
      }
      if (next.includes(current)) {
        kept[i] = part
        absorbed = true
        break
      }
      const prefix = commonPrefixLength(current, next)
      const shorter = Math.min(current.length, next.length)
      if (prefix >= MIN_SHARED_PREFIX_CHARS && shorter > 0 && prefix * 2 >= shorter) {
        if (next.length >= current.length) {
          kept[i] = part
        }
        absorbed = true
        break
      }
    }
    if (!absorbed) {
      kept.push(part)
    }
  }
  if (kept.length === 0) {
    return ""
  }
  let merged = kept[0] ?? ""
  for (let i = 1; i < kept.length; i += 1) {
    merged = mergeSnapshotWatchTextRaw(merged, kept[i] ?? "")
  }
  return merged
}

/**
 * EN: Split a capture that later restarts its own opening prefix.
 *     A virtualized scan can emit later turns and then jump back to an earlier turn.
 * JA: 自分の先頭接頭辞を後から再開する取得を分割する。
 *     仮想化走査は、後の発言のあとで前の発言へ戻ることがある。
 */
export function splitSnapshotWatchRestartedRuns(text: string, openingText = text): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim()
  if (normalized.length === 0) {
    return []
  }
  const mapped = compactWithMap(normalized)
  const opening = compactSnapshotWatchText(openingText)
  const seedLen = Math.min(OVERLAP_SEED_CHARS, opening.length)
  if (seedLen < MIN_SHARED_PREFIX_CHARS) {
    return [normalized]
  }
  const seed = opening.slice(0, seedLen)
  const cuts: number[] = [0]
  let from = openingText === text ? seedLen : 0
  while (from <= mapped.compact.length - seedLen) {
    const at = mapped.compact.indexOf(seed, from)
    if (at < 0) {
      break
    }
    const original = mapped.indexMap[at]
    if (original !== undefined && original > cuts[cuts.length - 1]!) {
      cuts.push(original)
    }
    from = at + seedLen
  }
  if (cuts.length === 1) {
    return [normalized]
  }
  const runs: string[] = []
  for (let i = 0; i < cuts.length; i += 1) {
    const start = cuts[i] ?? 0
    const end = i + 1 < cuts.length ? (cuts[i + 1] ?? normalized.length) : normalized.length
    const part = normalized.slice(start, end).trim()
    if (part.length > 0) {
      runs.push(part)
    }
  }
  return runs.length > 0 ? runs : [normalized]
}

function mergeSnapshotWatchTextRaw(archiveText: string, fragmentText: string): string {
  const archive = archiveText.replace(/\r\n/g, "\n").trim()
  const fragment = fragmentText.replace(/\r\n/g, "\n").trim()
  if (fragment.length === 0) {
    return archive
  }
  if (archive.length === 0) {
    return fragment
  }

  const contained = mergeByCompactContainment(archive, fragment)
  if (contained !== null) {
    return contained
  }

  const shared = mergeBySharedDocument(archive, fragment)
  if (shared !== null) {
    return shared
  }

  const lineMerged = stitchLines(splitSnapshotWatchLines(archive), splitSnapshotWatchLines(fragment))
  if (lineMerged !== null) {
    return lineMerged.join("\n")
  }

  const overlapMerged = mergeByCompactOverlap(archive, fragment)
  if (overlapMerged !== null) {
    return overlapMerged
  }

  const interiorMerged = mergeByInteriorAnchor(archive, fragment)
  if (interiorMerged !== null) {
    return interiorMerged
  }

  const novel = novelFragmentLines(archive, splitSnapshotWatchLines(fragment))
  if (novel.length === 0) {
    return archive
  }
  return `${archive}\n${SNAPSHOT_WATCH_GAP_LINE}\n${novel.join("\n")}`
}

/**
 * EN: Merge a newly seen text into the archive without shrinking unique content.
 * JA: 新しく見えたテキストを、固有内容を縮めずに統合する。
 */
export function stitchSnapshotWatchLines(
  archiveLines: readonly string[],
  fragmentLines: readonly string[]
): string[] {
  const merged = stitchSnapshotWatchText(archiveLines.join("\n"), fragmentLines.join("\n"))
  return splitSnapshotWatchLines(merged)
}

export function stitchSnapshotWatchText(archiveText: string, fragmentText: string): string {
  const archive = collapseSnapshotWatchDuplicateBlocks(archiveText)
  const runs = splitSnapshotWatchRestartedRuns(fragmentText, archive)
  let merged = archive
  if (runs.length <= 1) {
    merged = mergeSnapshotWatchTextRaw(merged, fragmentText)
    return collapseSnapshotWatchDuplicateBlocks(merged)
  }
  const leading = runs[0] ?? ""
  const leadingIsOpening = compactSnapshotWatchText(leading).startsWith(
    compactSnapshotWatchText(archive).slice(0, MIN_SHARED_PREFIX_CHARS)
  )
  const ordered = leadingIsOpening ? runs : [...runs.slice(1), leading]
  for (const run of ordered) {
    merged = mergeSnapshotWatchTextRaw(merged, run)
  }
  return collapseSnapshotWatchDuplicateBlocks(merged)
}

export function snapshotWatchLinesDisappeared(
  previousFullText: string,
  nextFullText: string
): boolean {
  const previous = compactLines(splitSnapshotWatchLines(previousFullText)).filter(
    (line) => compactLine(line).length >= 12
  )
  if (previous.length === 0) {
    return false
  }
  const next = new Set(
    compactLines(splitSnapshotWatchLines(nextFullText)).map((line) => compactLine(line))
  )
  let missing = 0
  for (const line of previous) {
    if (!next.has(compactLine(line))) {
      missing += 1
    }
  }
  return missing >= 3 && missing * 2 >= previous.length
}
