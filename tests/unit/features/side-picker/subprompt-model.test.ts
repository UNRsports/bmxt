/**
 * EN: Sub-prompt frame model (todo §38.P): candidate matching, Tab fill / cycle, caret split.
 * JA: サブプロンプト枠のモデル（todo §38.P）: 候補の絞り込み · Tab の補完と巡回 · キャレットの分割。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  caretSegments,
  clampMenuHi,
  matchCandidates,
  SUBPROMPT_MENU_START,
  tabCandidate,
  type SubPromptCandidate
} from "../../../../shared/lib/features/side-picker/subprompt/subprompt-model.ts"

const WORDS: SubPromptCandidate[] = [
  { token: "approve", help: "a" },
  { token: "deny", help: "d" },
  { token: "help", help: "h" }
]

describe("sub-prompt model (todo §38.P)", () => {
  it("matches by prefix, case-insensitively, and shows all for an empty line", () => {
    assert.deepEqual(
      matchCandidates(WORDS, "").map((c) => c.token),
      ["approve", "deny", "help"]
    )
    assert.deepEqual(
      matchCandidates(WORDS, "AP").map((c) => c.token),
      ["approve"]
    )
    assert.deepEqual(matchCandidates(WORDS, "x"), [])
  })

  it("fills on the first Tab and cycles on the next ones", () => {
    const first = tabCandidate(WORDS, "", SUBPROMPT_MENU_START, "forward")
    assert.deepEqual(first, { line: "approve", menu: { query: "", hi: 0 } })
    assert.ok(first !== null)
    const second = tabCandidate(WORDS, first.line, first.menu, "forward")
    assert.deepEqual(second, { line: "deny", menu: { query: "", hi: 1 } })
    assert.ok(second !== null)
    const back = tabCandidate(WORDS, second.line, second.menu, "backward")
    assert.deepEqual(back, { line: "approve", menu: { query: "", hi: 0 } })
    assert.equal(tabCandidate(WORDS, "zz", { query: "zz", hi: 0 }, "forward"), null)
  })

  it("keeps the highlight inside the list", () => {
    assert.equal(clampMenuHi(5, 2), 1)
    assert.equal(clampMenuHi(-1, 2), 0)
    assert.equal(clampMenuHi(3, 0), 0)
  })

  it("splits the line around the caret without breaking surrogate pairs", () => {
    assert.deepEqual(caretSegments("abc", 1), { before: "a", at: "b", after: "c", atEnd: false })
    assert.deepEqual(caretSegments("abc", 9), { before: "abc", at: " ", after: "", atEnd: true })
    assert.deepEqual(caretSegments("a😀b", 1), { before: "a", at: "😀", after: "b", atEnd: false })
  })
})
