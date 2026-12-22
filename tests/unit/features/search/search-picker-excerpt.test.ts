import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { excerptAroundNeedle, excerptAroundNeedleWithHighlight } from "../../../../shared/lib/features/search/search-picker-excerpt.ts"

describe("excerptAroundNeedle", () => {
  it("centers on a case-insensitive needle with ellipsis", () => {
    const text =
      "prefix-" + "x".repeat(60) + "ベンチマーク" + "y".repeat(60) + "-suffix"
    const out = excerptAroundNeedle(text, "ベンチ", 30)
    assert.ok(out.includes("ベンチ"))
    assert.ok(out.startsWith("…"))
    assert.ok(out.endsWith("…"))
  })

  it("counts the context in UTF-8 bytes and keeps characters whole", () => {
    const text = "あ".repeat(40) + "ベンチ" + "い".repeat(40)
    const out = excerptAroundNeedle(text, "ベンチ", 30)
    assert.equal(out, `…${"あ".repeat(10)}ベンチ${"い".repeat(10)}…`)
  })

  it("does not split an emoji at the window edge", () => {
    const text = "😀".repeat(20) + "hit" + "😀".repeat(20)
    const out = excerptAroundNeedle(text, "hit", 10)
    assert.equal(out, `…${"😀".repeat(2)}hit${"😀".repeat(2)}…`)
  })

  it("returns full short text when needle is empty", () => {
    assert.equal(excerptAroundNeedle("short line", ""), "short line")
  })

  it("centers on the nth occurrence for highlight index", () => {
    const text = "aaa foo bbb foo ccc"
    const second = excerptAroundNeedleWithHighlight(text, "foo", 8, 1)
    assert.ok(second.text.includes("bbb foo ccc"))
    assert.equal(second.highlightOccurrence, 1)
  })
})
