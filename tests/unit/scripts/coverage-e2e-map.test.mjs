/** EN: Source-map mapping used by `pnpm run coverage -- e2e`. */
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  applyLineHits,
  coveredOriginalLines,
  decodeMappings,
  resolveMapSource
} from "../../../scripts/coverage/e2e-map.mjs"
import { unloadedFile } from "../../../scripts/coverage/report.mjs"

describe("e2e coverage map", () => {
  it("decodes a one-line mapping onto the original line", () => {
    // EN: generated column 0 maps to source 0, line 0, column 0. Segment `AAAA`.
    const decoded = decodeMappings("AAAA", 1)
    assert.equal(decoded.length, 1)
    assert.deepEqual(decoded[0][0], {
      column: 0,
      sourceIndex: 0,
      sourceLine: 0,
      sourceColumn: 0
    })
  })

  it("marks the original line covered by a counted range", () => {
    const generated = "const a = 1\n"
    const map = { sources: ["shared/lib/features/nav/a.ts"], mappings: "AAAA" }
    const hits = coveredOriginalLines(generated, map, [{ startOffset: 0, endOffset: 5, count: 1 }])
    assert.deepEqual([...hits.get("shared/lib/features/nav/a.ts")], [1])
  })

  it("marks every original line mapped inside a minified range", () => {
    const generated = "ab"
    // EN: column 0 -> source line 0; column 1 -> source line 1 (`AACA` advances the source line).
    const map = { sources: ["shared/lib/features/nav/a.ts"], mappings: "AAAA,CACA" }
    const hits = coveredOriginalLines(generated, map, [{ startOffset: 0, endOffset: 2, count: 1 }])
    assert.deepEqual([...hits.get("shared/lib/features/nav/a.ts")].sort((a, b) => a - b), [1, 2])
  })

  it("resolves a relative map source against the repo root", () => {
    const resolved = resolveMapSource(
      "/repo/.output/chrome-mv3/chunks/a.js.map",
      "../../../shared/lib/features/nav/a.ts",
      "/repo"
    )
    assert.equal(resolved, "shared/lib/features/nav/a.ts")
  })

  it("resolves an esbuild source through an absolute sourceRoot", () => {
    const resolved = resolveMapSource(
      "/repo/.output/chrome-mv3/background-services.js.map",
      "../lib/features/nav/a.ts",
      "/repo",
      "/repo/shared/public"
    )
    assert.equal(resolved, "shared/lib/features/nav/a.ts")
  })

  it("adds e2e hits onto an uncovered unit record", () => {
    const file = unloadedFile("a.ts", "one\ntwo\n")
    assert.equal(applyLineHits(file, [2]), 1)
    assert.equal(file.counts.lines.hit, 1)
    assert.deepEqual(file.uncovered, [1])
  })
})
