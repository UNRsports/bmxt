/**
 * EN: Sub-prompt frame model (todo §38.P / §38.R): candidate matching, menu keys, caret split.
 * JA: サブプロンプト枠のモデル（todo §38.P / §38.R）: 候補の絞り込み · 候補メニューのキー · キャレットの分割。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  caretSegments,
  clampMenuHi,
  liveSubPromptLine,
  matchCandidates,
  menuAlignedToLiveLine,
  menuKey,
  menuMatches,
  SUBPROMPT_MENU_START,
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

  it("moves the highlight with ↓ / Tab (wrapping) and ↑ / Shift+Tab like the main prompt", () => {
    const start = SUBPROMPT_MENU_START
    assert.deepEqual(menuKey(WORDS, "", start, "down"), { kind: "menu", menu: { ...start, hi: 1 } })
    assert.deepEqual(menuKey(WORDS, "", { ...start, hi: 2 }, "tab"), {
      kind: "menu",
      menu: { ...start, hi: 0 }
    })
    assert.deepEqual(menuKey(WORDS, "", { ...start, hi: 2 }, "up"), {
      kind: "menu",
      menu: { ...start, hi: 1 }
    })
    assert.deepEqual(menuKey(WORDS, "", start, "shiftTab"), {
      kind: "menu",
      menu: { ...start, hi: 2 }
    })
  })

  it("closes on ↑ at the first item and on Esc; a closed menu passes keys until Tab", () => {
    const start = SUBPROMPT_MENU_START
    const closed = { ...start, dismissed: true }
    assert.deepEqual(menuKey(WORDS, "", start, "up"), { kind: "menu", menu: closed })
    assert.deepEqual(menuKey(WORDS, "", { ...start, hi: 1 }, "escape"), { kind: "menu", menu: closed })
    assert.deepEqual(menuMatches(WORDS, closed), [])
    assert.deepEqual(menuKey(WORDS, "", closed, "down"), { kind: "pass" })
    assert.deepEqual(menuKey(WORDS, "", closed, "escape"), { kind: "pass" })
    assert.deepEqual(menuKey(WORDS, "", closed, "enter"), { kind: "pass" })
    assert.deepEqual(menuKey(WORDS, "de", { query: "de", hi: 0, dismissed: true }, "tab"), {
      kind: "menu",
      menu: { query: "de", hi: 0, dismissed: false }
    })
  })

  it("Enter puts the highlighted word on the line, then submits it", () => {
    const start = SUBPROMPT_MENU_START
    const filled = menuKey(WORDS, "", { ...start, hi: 1 }, "enter")
    assert.deepEqual(filled, {
      kind: "fill",
      line: "deny",
      menu: { query: "deny", hi: 0, dismissed: true }
    })
    assert.deepEqual(menuKey(WORDS, "deny", { query: "deny", hi: 0, dismissed: true }, "enter"), {
      kind: "pass"
    })
    assert.deepEqual(menuKey(WORDS, "Deny", { query: "Deny", hi: 0, dismissed: false }, "enter"), {
      kind: "submit"
    })
    assert.deepEqual(menuKey(WORDS, "zz", { query: "zz", hi: 0, dismissed: false }, "enter"), {
      kind: "pass"
    })
  })

  it("keeps the highlight inside the list", () => {
    assert.equal(clampMenuHi(5, 2), 1)
    assert.equal(clampMenuHi(-1, 2), 0)
    assert.equal(clampMenuHi(3, 0), 0)
  })

  it("keys use the live typed line even when React line and menu query have not caught up", () => {
    const grant: SubPromptCandidate[] = [
      { token: "1", help: "once" },
      { token: "2", help: "session" },
      { token: "q", help: "deny" }
    ]
    assert.equal(liveSubPromptLine("2", ""), "2")
    assert.equal(liveSubPromptLine(null, "2"), "2")
    const staleMenu = SUBPROMPT_MENU_START
    assert.equal(menuKey(grant, "2", staleMenu, "enter").kind, "fill")
    const aligned = menuAlignedToLiveLine(staleMenu, "2")
    assert.deepEqual(aligned, { query: "2", hi: 0, dismissed: false })
    assert.deepEqual(menuKey(grant, "2", aligned, "enter"), { kind: "submit" })
    assert.deepEqual(menuAlignedToLiveLine(aligned, "2"), aligned)
  })

  it("splits the line around the caret without breaking surrogate pairs", () => {
    assert.deepEqual(caretSegments("abc", 1), { before: "a", at: "b", after: "c", atEnd: false })
    assert.deepEqual(caretSegments("abc", 9), { before: "abc", at: " ", after: "", atEnd: true })
    assert.deepEqual(caretSegments("a😀b", 1), { before: "a", at: "😀", after: "b", atEnd: false })
  })
})
