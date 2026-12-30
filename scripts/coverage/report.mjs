/**
 * EN: Pure helpers for `scripts/coverage.mjs`: argument parsing, LCOV parsing and the summary.
 * JA: `scripts/coverage.mjs` 用の純粋な補助関数。引数の解析、LCOV の解析、集計を行う。
 */

export const LANGUAGES = ["ts", "rust", "e2e"]
const DEFAULT_LANGUAGES = ["ts", "rust"]
const DEFAULT_TOP = 20
const MAX_TOP = 1000

/**
 * EN: Parse `[ts|rust|e2e ...] [--min-lines <0-100>] [--top <1-1000>]`. Throws on anything else.
 *     `e2e` measures Chrome e2e coverage merged with the TypeScript unit coverage.
 * JA: `[ts|rust|e2e ...] [--min-lines <0-100>] [--top <1-1000>]` を解析する。それ以外は例外にする。
 *     `e2e` は Chrome の e2e カバレッジを TypeScript の unit カバレッジと合算して測る。
 */
export function parseCoverageArgs(argv) {
  const args = argv.filter((arg) => arg !== "--")
  const languages = []
  let minLines = null
  let top = DEFAULT_TOP
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === "--min-lines") {
      const value = args[i + 1] ?? ""
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) > 100) {
        throw new Error(`--min-lines needs a number from 0 to 100: ${JSON.stringify(value)}`)
      }
      minLines = Number(value)
      i += 1
    } else if (arg === "--top") {
      const value = args[i + 1] ?? ""
      if (!/^\d{1,4}$/.test(value) || Number(value) < 1 || Number(value) > MAX_TOP) {
        throw new Error(`--top needs an integer from 1 to ${String(MAX_TOP)}: ${JSON.stringify(value)}`)
      }
      top = Number(value)
      i += 1
    } else if (LANGUAGES.includes(arg)) {
      if (!languages.includes(arg)) {
        languages.push(arg)
      }
    } else {
      throw new Error(`unknown argument: ${JSON.stringify(arg)}`)
    }
  }
  if (languages.length === 0) {
    languages.push(...DEFAULT_LANGUAGES)
  }
  return { languages, minLines, top }
}

function emptyCounts() {
  return { lines: { hit: 0, total: 0 }, functions: { hit: 0, total: 0 }, branches: { hit: 0, total: 0 } }
}

const LCOV_FIELDS = {
  LF: ["lines", "total"],
  LH: ["lines", "hit"],
  FNF: ["functions", "total"],
  FNH: ["functions", "hit"],
  BRF: ["branches", "total"],
  BRH: ["branches", "hit"]
}

function parseCount(text, line) {
  if (!/^\d+$/.test(text)) {
    throw new Error(`malformed LCOV line: ${JSON.stringify(line)}`)
  }
  return Number(text)
}

/** EN: Per-file totals and uncovered line numbers from an LCOV tracefile. */
export function parseLcov(text) {
  const files = []
  let current = null
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (line.startsWith("SF:")) {
      current = { path: line.slice(3), counts: emptyCounts(), uncovered: [] }
      continue
    }
    if (current === null) {
      continue
    }
    if (line === "end_of_record") {
      files.push(current)
      current = null
      continue
    }
    const colon = line.indexOf(":")
    if (colon < 0) {
      continue
    }
    const key = line.slice(0, colon)
    const value = line.slice(colon + 1)
    if (key === "DA") {
      const [lineNo = "", hits = ""] = value.split(",")
      if (parseCount(hits, line) === 0) {
        current.uncovered.push(parseCount(lineNo, line))
      }
    } else if (Object.hasOwn(LCOV_FIELDS, key)) {
      const [metric, side] = LCOV_FIELDS[key]
      current.counts[metric][side] = parseCount(value, line)
    }
  }
  if (current !== null) {
    throw new Error(`LCOV record without end_of_record: ${current.path}`)
  }
  return files
}

/**
 * EN: A record for a file the tests never loaded. Node counts every physical line of a loaded
 *     file, so the same count is used here with no hits.
 * JA: テストが一度も読み込まなかったファイルの記録。Node は読み込んだファイルの全行を数えるため、
 *     同じ数え方で実行 0 回として扱う。
 */
export function unloadedFile(path, source) {
  const lines = source.split("\n")
  if (source.endsWith("\n")) {
    lines.pop()
  }
  const counts = emptyCounts()
  counts.lines.total = lines.length
  const uncovered = lines.map((_, index) => index + 1)
  return { path, counts, uncovered }
}

/** EN: Collapse sorted line numbers into ranges such as `3-7,12`. */
export function formatRanges(lineNumbers) {
  const sorted = [...new Set(lineNumbers)].sort((a, b) => a - b)
  const ranges = []
  let start = null
  let end = null
  for (const n of sorted) {
    if (start !== null && n === end + 1) {
      end = n
      continue
    }
    if (start !== null) {
      ranges.push(start === end ? String(start) : `${String(start)}-${String(end)}`)
    }
    start = n
    end = n
  }
  if (start !== null) {
    ranges.push(start === end ? String(start) : `${String(start)}-${String(end)}`)
  }
  return ranges.join(",")
}

function addCounts(into, from) {
  for (const metric of ["lines", "functions", "branches"]) {
    into[metric].hit += from[metric].hit
    into[metric].total += from[metric].total
  }
}

export function percent(count) {
  if (count.total === 0) {
    return null
  }
  return (count.hit / count.total) * 100
}

/** EN: Group key: the feature folder for TS, the crate for Rust. */
export function groupOf(path) {
  const parts = path.split("/")
  if (path.startsWith("shared/lib/features/")) {
    return parts.slice(0, 4).join("/")
  }
  if (path.startsWith("shared/crates/")) {
    return parts.slice(0, 3).join("/")
  }
  if (path.startsWith("hosts/")) {
    return parts.slice(0, 2).join("/")
  }
  return parts.slice(0, Math.min(3, parts.length - 1)).join("/")
}

/** EN: Totals, per-group totals and the files with the most uncovered lines. */
export function summarize(files, top) {
  const totals = emptyCounts()
  const groups = new Map()
  for (const file of files) {
    addCounts(totals, file.counts)
    const key = groupOf(file.path)
    const group = groups.get(key) ?? emptyCounts()
    addCounts(group, file.counts)
    groups.set(key, group)
  }
  const groupRows = [...groups.entries()]
    .map(([path, counts]) => ({ path, counts }))
    .sort((a, b) => uncoveredLines(b) - uncoveredLines(a) || a.path.localeCompare(b.path))
  const worst = files
    .filter((file) => uncoveredLines(file) > 0)
    .sort((a, b) => uncoveredLines(b) - uncoveredLines(a) || a.path.localeCompare(b.path))
    .slice(0, top)
  return { totals, groups: groupRows, worst }
}

function uncoveredLines(entry) {
  return entry.counts.lines.total - entry.counts.lines.hit
}

function formatCount(count) {
  const value = percent(count)
  if (value === null) {
    return "n/a"
  }
  return `${value.toFixed(1)}% (${String(count.hit)}/${String(count.total)})`
}

function formatCounts(counts) {
  return `lines ${formatCount(counts.lines)} · functions ${formatCount(counts.functions)} · branches ${formatCount(counts.branches)}`
}

/** EN: Human-readable report for one language. */
export function renderReport(report, { listNotLoaded = true } = {}) {
  const out = []
  out.push(`== ${report.language} ==`)
  out.push(`measured files: ${String(report.fileCount)}`)
  out.push(`total: ${formatCounts(report.summary.totals)}`)
  if (report.notLoaded !== null) {
    out.push(
      `files never loaded by the tests: ${String(report.notLoaded.length)} of ${String(report.fileCount)} (counted as uncovered lines; functions and branches cover loaded files only)`
    )
    out.push(`loaded files only: lines ${formatCount(report.loadedLines)}`)
  }
  if (report.excludedTsx !== null) {
    out.push(`.tsx files outside this measurement: ${String(report.excludedTsx)}`)
  }
  out.push("")
  out.push("by group (most uncovered lines first):")
  for (const group of report.summary.groups) {
    out.push(`  ${group.path}  ${formatCounts(group.counts)}`)
  }
  out.push("")
  out.push("files with the most uncovered lines:")
  for (const file of report.summary.worst) {
    out.push(`  ${file.path}  ${formatCount(file.counts.lines)}`)
    out.push(`    uncovered: ${formatRanges(file.uncovered)}`)
  }
  if (listNotLoaded && report.notLoaded !== null && report.notLoaded.length > 0) {
    out.push("")
    out.push("files never loaded by the tests:")
    for (const path of report.notLoaded) {
      out.push(`  ${path}`)
    }
  }
  return out.join("\n")
}

/** EN: True when the line coverage meets `minLines` (always true without a threshold). */
export function meetsThreshold(totals, minLines) {
  if (minLines === null) {
    return true
  }
  const value = percent(totals.lines)
  return value !== null && value >= minLines
}
