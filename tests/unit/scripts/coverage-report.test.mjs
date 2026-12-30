/** EN: Coverage report helpers (`scripts/coverage/report.mjs`). */
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  formatRanges,
  groupOf,
  meetsThreshold,
  parseCoverageArgs,
  parseLcov,
  renderReport,
  summarize,
  unloadedFile
} from "../../../scripts/coverage/report.mjs"

const LCOV = [
  "TN:",
  "SF:shared/lib/features/nav/a.ts",
  "FNF:2",
  "FNH:1",
  "BRF:4",
  "BRH:2",
  "DA:1,1",
  "DA:2,0",
  "DA:3,0",
  "DA:5,0",
  "LF:4",
  "LH:1",
  "end_of_record",
  "SF:shared/lib/features/sync/b.ts",
  "DA:1,3",
  "LF:1",
  "LH:1",
  "end_of_record",
  ""
].join("\n")

describe("coverage report", () => {
  it("parses arguments and rejects unknown or out-of-range values", () => {
    assert.deepEqual(parseCoverageArgs([]), { languages: ["ts", "rust"], minLines: null, top: 20 })
    assert.deepEqual(parseCoverageArgs(["e2e"]), { languages: ["e2e"], minLines: null, top: 20 })
    assert.deepEqual(parseCoverageArgs(["--", "rust", "--min-lines", "70.5", "--top", "5"]), {
      languages: ["rust"],
      minLines: 70.5,
      top: 5
    })
    assert.throws(() => parseCoverageArgs(["go"]))
    assert.throws(() => parseCoverageArgs(["--min-lines", "101"]))
    assert.throws(() => parseCoverageArgs(["--min-lines"]))
    assert.throws(() => parseCoverageArgs(["--top", "0"]))
  })

  it("reads LCOV totals and uncovered lines", () => {
    const files = parseLcov(LCOV)
    assert.equal(files.length, 2)
    assert.deepEqual(files[0].counts.lines, { hit: 1, total: 4 })
    assert.deepEqual(files[0].counts.branches, { hit: 2, total: 4 })
    assert.deepEqual(files[0].uncovered, [2, 3, 5])
    assert.throws(() => parseLcov("SF:a.ts\nLF:x\nend_of_record\n"))
    assert.throws(() => parseLcov("SF:a.ts\nLF:1\n"))
  })

  it("counts every line of a file the tests never loaded as uncovered", () => {
    assert.deepEqual(unloadedFile("a.ts", "a\nb\n").counts.lines, { hit: 0, total: 2 })
    assert.deepEqual(unloadedFile("a.ts", "a\nb").uncovered, [1, 2])
  })

  it("formats line ranges and groups files", () => {
    assert.equal(formatRanges([5, 3, 2, 9, 10]), "2-3,5,9-10")
    assert.equal(formatRanges([]), "")
    assert.equal(groupOf("shared/lib/features/nav/x/a.ts"), "shared/lib/features/nav")
    assert.equal(groupOf("shared/crates/bmxt-core/src/lib.rs"), "shared/crates/bmxt-core")
    assert.equal(groupOf("hosts/cli/src/main.rs"), "hosts/cli")
    assert.equal(groupOf("shared/entrypoints/background/index.ts"), "shared/entrypoints/background")
  })

  it("summarizes, renders and checks the threshold", () => {
    const summary = summarize(parseLcov(LCOV), 10)
    assert.deepEqual(summary.totals.lines, { hit: 2, total: 5 })
    assert.equal(summary.groups[0].path, "shared/lib/features/nav")
    assert.deepEqual(
      summary.worst.map((file) => file.path),
      ["shared/lib/features/nav/a.ts"]
    )
    const report = {
      language: "TypeScript",
      fileCount: 3,
      summary,
      notLoaded: ["c.ts"],
      loadedLines: summary.totals.lines,
      excludedTsx: 1
    }
    const text = renderReport(report)
    assert.match(text, /lines 40\.0% \(2\/5\)/)
    assert.match(text, /uncovered: 2-3,5/)
    assert.match(text, /never loaded by the tests: 1 of 3/)
    assert.match(text, /\n {2}c\.ts/)
    assert.doesNotMatch(renderReport(report, { listNotLoaded: false }), /c\.ts/)
    assert.equal(meetsThreshold(summary.totals, null), true)
    assert.equal(meetsThreshold(summary.totals, 40), true)
    assert.equal(meetsThreshold(summary.totals, 41), false)
  })
})
