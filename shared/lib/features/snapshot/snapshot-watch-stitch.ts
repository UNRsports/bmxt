export const SNAPSHOT_WATCH_GAP_LINE = "<!-- bmxt watch gap -->"

export function splitSnapshotWatchLines(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/g, ""))
}

function linesEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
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
      if (haystack[start + i] !== needle[i]) {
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
      if (leftTail[leftTail.length - size + i] !== rightHead[i]) {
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

/**
 * EN: Merge a newly seen line sequence into the archive without shrinking it.
 * JA: 新しく見えた行を、アーカイブを縮めずに統合する。
 */
export function stitchSnapshotWatchLines(
  archiveLines: readonly string[],
  fragmentLines: readonly string[]
): string[] {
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
    return [...archive, SNAPSHOT_WATCH_GAP_LINE, ...fragment]
  }
  if (prependOverlap > appendOverlap) {
    return [...fragment.slice(0, fragment.length - prependOverlap), ...archive]
  }
  return [...archive, ...fragment.slice(appendOverlap)]
}

export function stitchSnapshotWatchText(archiveText: string, fragmentText: string): string {
  return stitchSnapshotWatchLines(
    splitSnapshotWatchLines(archiveText),
    splitSnapshotWatchLines(fragmentText)
  ).join("\n")
}

export function snapshotWatchLinesDisappeared(
  previousFullText: string,
  nextFullText: string
): boolean {
  const previous = compactLines(splitSnapshotWatchLines(previousFullText)).filter(
    (line) => line.length >= 12
  )
  if (previous.length === 0) {
    return false
  }
  const next = new Set(compactLines(splitSnapshotWatchLines(nextFullText)))
  let missing = 0
  for (const line of previous) {
    if (!next.has(line)) {
      missing += 1
    }
  }
  return missing >= 3 && missing * 2 >= previous.length
}
