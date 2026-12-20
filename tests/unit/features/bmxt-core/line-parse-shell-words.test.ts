import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  parseHttpUrlCandidate,
  splitShellWords,
  stripWrappingQuotes
} from "../../../../shared/lib/features/bmxt-core/line-parse.ts"
import { parseOpenPayload } from "../../../../shared/lib/features/sync/bus/parse-open-payload.ts"

describe("parseHttpUrlCandidate", () => {
  it("rejects control characters like bmxt-core", () => {
    assert.equal(parseHttpUrlCandidate("http:///\u001b"), null)
    assert.equal(parseHttpUrlCandidate("https://a\u0000.example/"), null)
    assert.equal(parseHttpUrlCandidate("https://a.example/\u007f"), null)
    assert.equal(parseHttpUrlCandidate("https://a.example/\u009b"), null)
    assert.equal(parseHttpUrlCandidate("https://例え.example/パス?q=%1B"), "https://例え.example/パス?q=%1B")
  })
})

describe("splitShellWords", () => {
  it("splits on whitespace outside quotes and removes quoting", () => {
    assert.deepEqual(splitShellWords("group rename 5 '仕事 メモ'"), [
      "group",
      "rename",
      "5",
      "仕事 メモ"
    ])
    assert.deepEqual(splitShellWords('a "b \\"c\\" d" e'), ["a", 'b "c" d', "e"])
  })

  it("decodes picker shellQuote apostrophe escapes", () => {
    assert.deepEqual(splitShellWords("--title 'it'\\''s'"), ["--title", "it's"])
  })

  it("keeps an unclosed quote literal", () => {
    assert.deepEqual(splitShellWords("don't stop"), ["don't", "stop"])
  })

  it("keeps backslashes that do not escape quotes or whitespace", () => {
    assert.deepEqual(splitShellWords("C:\\path"), ["C:\\path"])
  })
})

describe("stripWrappingQuotes", () => {
  it("strips only a matching surrounding pair", () => {
    assert.equal(stripWrappingQuotes("'仕事'"), "仕事")
    assert.equal(stripWrappingQuotes('"仕事"'), "仕事")
    assert.equal(stripWrappingQuotes("'仕事\""), "'仕事\"")
    assert.equal(stripWrappingQuotes("'"), "'")
  })
})

describe("parseOpenPayload", () => {
  it("unquotes a --group title with spaces", () => {
    const parsed = parseOpenPayload("https://a.example/ --group '仕事 メモ' --close")
    assert.deepEqual(parsed, {
      urls: ["https://a.example/"],
      groupTitle: "仕事 メモ",
      closeAfter: true
    })
  })
})
