import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { dedupeSelectorCandidates } from "../../../../shared/lib/features/snapshot/snapshot-selector-candidates-in-page.ts"

describe("dedupeSelectorCandidates", () => {
  it("keeps one shorter stable selector per sample", () => {
    const kept = dedupeSelectorCandidates([
      { selector: "div.wrap > div > div > p", bytes: 40, sample: "hello" },
      { selector: "#log", bytes: 40, sample: "hello" },
      { selector: "main", bytes: 12, sample: "other" }
    ])
    assert.deepEqual(
      kept.map((item) => item.selector),
      ["#log", "main"]
    )
  })
})
