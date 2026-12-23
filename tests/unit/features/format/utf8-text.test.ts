/**
 * EN: UTF-8 length helpers (todo §40) — counts match TextEncoder, cuts never split a code point.
 * JA: UTF-8 の長さの共通部品 — 数え方は TextEncoder と一致し、コードポイントを裂かない。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import fc from "fast-check"
import {
  clipUtf8,
  clipUtf8WithEllipsis,
  exceedsUtf8Bytes,
  isWellFormedText,
  splitUtf8,
  toWellFormedText,
  utf8ByteLength
} from "../../../../shared/lib/features/format/utf8-text.ts"

const encoder = new TextEncoder()

describe("utf8ByteLength", () => {
  it("counts ASCII, kana, emoji and lone surrogates like TextEncoder", () => {
    assert.equal(utf8ByteLength(""), 0)
    assert.equal(utf8ByteLength("abc"), 3)
    assert.equal(utf8ByteLength("é"), 2)
    assert.equal(utf8ByteLength("日本"), 6)
    assert.equal(utf8ByteLength("🍣"), 4)
    assert.equal(utf8ByteLength("\ud83c"), 3)
    assert.equal(utf8ByteLength("a\udc00b"), 5)
  })

  it("matches TextEncoder for any string", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        assert.equal(utf8ByteLength(text), encoder.encode(text).length)
      })
    )
  })

  it("exceedsUtf8Bytes agrees with the full count", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), fc.nat(64), (text, max) => {
        assert.equal(exceedsUtf8Bytes(text, max), utf8ByteLength(text) > max)
      })
    )
  })
})

describe("clipUtf8", () => {
  it("never splits a surrogate pair", () => {
    assert.equal(clipUtf8("a🍣b", 4), "a")
    assert.equal(clipUtf8("a🍣b", 5), "a🍣")
    assert.equal(clipUtf8("日本語", 7), "日本")
  })

  it("is the longest well-formed prefix within the budget", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.nat(40), (text, max) => {
        const clipped = clipUtf8(text, max)
        assert.ok(text.startsWith(clipped))
        assert.ok(utf8ByteLength(clipped) <= max)
        assert.ok(isWellFormedText(clipped))
        if (clipped.length < text.length) {
          const next = text.codePointAt(clipped.length) ?? 0
          const nextBytes = encoder.encode(String.fromCodePoint(next)).length
          assert.ok(utf8ByteLength(clipped) + nextBytes > max)
        }
      })
    )
  })

  it("adds an ellipsis only when clipped and stays within the budget", () => {
    assert.equal(clipUtf8WithEllipsis("abcdef", 6), "abcdef")
    assert.equal(clipUtf8WithEllipsis("abcdefgh", 6), "abc…")
    assert.equal(clipUtf8WithEllipsis("日本語", 8), "日…")
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.integer({ min: 3, max: 40 }), (text, max) => {
        assert.ok(utf8ByteLength(clipUtf8WithEllipsis(text, max)) <= max)
      })
    )
  })
})

describe("splitUtf8", () => {
  it("rejects pieces smaller than one code point", () => {
    assert.throws(() => splitUtf8("abc", 3), RangeError)
    assert.deepEqual(splitUtf8("", 4), [])
  })

  it("round-trips with every piece well-formed and within the budget", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.integer({ min: 4, max: 32 }), (text, max) => {
        const pieces = splitUtf8(text, max)
        assert.equal(pieces.join(""), text)
        for (const piece of pieces) {
          assert.ok(piece.length > 0)
          assert.ok(utf8ByteLength(piece) <= max)
          assert.ok(isWellFormedText(piece))
        }
      })
    )
  })
})

describe("toWellFormedText", () => {
  it("replaces lone surrogates and keeps pairs", () => {
    assert.equal(toWellFormedText("a🍣b"), "a🍣b")
    assert.equal(toWellFormedText("a\ud83cb"), "a\ufffdb")
    assert.equal(toWellFormedText("\udc00"), "\ufffd")
    assert.equal(isWellFormedText("a\ud83c"), false)
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        const fixed = toWellFormedText(text)
        assert.ok(isWellFormedText(fixed))
        assert.equal(fixed.length, text.length)
      })
    )
  })
})
