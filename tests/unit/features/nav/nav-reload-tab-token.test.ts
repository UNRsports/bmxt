import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  deleteNavReloadTabBlockAtCursor,
  deleteNavReloadTabBlockForwardAtCursor,
  findNavReloadTabTokenSpans,
  formatNavReloadTabToken,
  isNavReloadTabBlockFocused,
  moveNavReloadTabBlockCaret,
  matchesNavReloadTabNeedle,
  navReloadTabCompletionZone,
  parseNavReloadTabToken,
  snapNavReloadTabBlockCaret,
  truncateNavReloadChipTitle
} from "../../../../shared/lib/features/nav/nav-reload-tab-token.ts"

describe("nav-reload-tab-token", () => {
  it("parses and formats #t:<id>", () => {
    assert.equal(formatNavReloadTabToken(42), "#t:42")
    assert.equal(parseNavReloadTabToken("#t:42"), 42)
    assert.equal(parseNavReloadTabToken("nope"), null)
  })

  it("finds spans in a line", () => {
    const spans = findNavReloadTabTokenSpans("echo #t:1 #t:99")
    assert.equal(spans.length, 2)
    assert.equal(spans[0]?.tabId, 1)
    assert.equal(spans[1]?.tabId, 99)
  })

  it("deletes a whole block on backspace into #t:id", () => {
    const line = "echo #t:12 "
    const atEndOfToken = line.indexOf("#t:12") + "#t:12".length
    const result = deleteNavReloadTabBlockAtCursor(line, atEndOfToken)
    assert.ok(result)
    assert.equal(result.line, "echo ")
    assert.equal(result.cursor, "echo ".length)
  })

  it("deletes the whole block when backspace is on the trailing space after #t:id", () => {
    const line = "echo #t:12 "
    const afterSpace = line.length
    const result = deleteNavReloadTabBlockAtCursor(line, afterSpace)
    assert.ok(result)
    assert.equal(result.line, "echo ")
  })

  it("deletes a whole block on forward delete at #t:id start", () => {
    const line = "echo #t:12 "
    const atStart = line.indexOf("#t:12")
    const result = deleteNavReloadTabBlockForwardAtCursor(line, atStart)
    assert.ok(result)
    assert.equal(result.line, "echo ")
    assert.equal(result.cursor, "echo ".length)
  })

  it("treats caret on a block as focused for chip UI", () => {
    const line = "echo #t:12"
    const span = findNavReloadTabTokenSpans(line)[0]!
    assert.equal(isNavReloadTabBlockFocused(line, span.start, span), true)
    assert.equal(isNavReloadTabBlockFocused(line, span.end, span), true)
    assert.equal(isNavReloadTabBlockFocused(line, span.start - 1, span), false)
  })

  it("truncates long chip titles with an ellipsis", () => {
    assert.equal(truncateNavReloadChipTitle("short", 72), "short")
    assert.equal(truncateNavReloadChipTitle("abcdefghij", 7), "abcd…")
    assert.equal(truncateNavReloadChipTitle("あいうえおかきくけこ", 15), "あいうえ…")
    assert.equal(truncateNavReloadChipTitle("あいうえおかきくけこ", 16), "あいうえ…")
    assert.equal(truncateNavReloadChipTitle("abcdef", 3), "…")
  })

  it("moves caret one #t: block at a time", () => {
    const line = "echo #t:1 #t:22 #t:333"
    const spans = findNavReloadTabTokenSpans(line)
    assert.equal(spans.length, 3)
    const a = spans[0]!.end
    const b = spans[1]!.end
    const c = spans[2]!.end
    assert.equal(moveNavReloadTabBlockCaret(line, a, 1), b)
    assert.equal(moveNavReloadTabBlockCaret(line, b, 1), c)
    assert.equal(moveNavReloadTabBlockCaret(line, b, -1), a)
    assert.equal(moveNavReloadTabBlockCaret(line, a, -1), spans[0]!.start)
    assert.equal(moveNavReloadTabBlockCaret(line, spans[0]!.start - 1, 1), a)
    assert.equal(moveNavReloadTabBlockCaret(line, spans[1]!.start + 2, 1), b)
    assert.equal(snapNavReloadTabBlockCaret(line, spans[1]!.start + 2), b)
  })

  it("filters tab candidates by title or @url", () => {
    assert.equal(matchesNavReloadTabNeedle("Hello World", "https://ex.com/a", ""), true)
    assert.equal(matchesNavReloadTabNeedle("Hello World", "https://ex.com/a", "hello"), true)
    assert.equal(matchesNavReloadTabNeedle("Hello World", "https://ex.com/a", "xyz"), false)
    assert.equal(matchesNavReloadTabNeedle("Hello", "https://github.com/x", "@github"), true)
    assert.equal(matchesNavReloadTabNeedle("Hello", "https://example.com", "@github"), false)
    assert.equal(matchesNavReloadTabNeedle("Hello", "https://github.com/x", "@"), true)
    assert.equal(matchesNavReloadTabNeedle("Hello", "https://github.com/x", "github"), false)
  })

  it("does not open a live tab completion zone for tab-verbs", () => {
    assert.equal(navReloadTabCompletionZone("back ", "back ".length), null)
    assert.equal(navReloadTabCompletionZone("forward ", "forward ".length), null)
    assert.equal(navReloadTabCompletionZone("reload ", "reload ".length), null)
    assert.equal(navReloadTabCompletionZone("back", "back".length), null)
  })
})
