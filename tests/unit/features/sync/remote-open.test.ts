import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  sanitizeGroupColor,
  sanitizeGroupTitle,
  sanitizeRemoteOpenUrls
} from "../../../../shared/lib/features/sync/bus/remote-open-sanitize.ts"

describe("sync remote open sanitize", () => {
  it("keeps only http(s) urls and caps count", () => {
    const urls = sanitizeRemoteOpenUrls([
      "https://example.com/a",
      "javascript:alert(1)",
      "http://localhost:3000",
      "chrome://extensions",
      "https://example.com/b"
    ])
    assert.deepEqual(urls, ["https://example.com/a", "http://localhost:3000/", "https://example.com/b"])
  })

  it("rejects urls containing control characters instead of letting URL() normalize them", () => {
    const urls = sanitizeRemoteOpenUrls([
      "http://ev\nil.com/",
      "https://a.example/\tx",
      "http:///\u001b",
      "https://a\u0000.example/",
      "https://a.example/\u007f",
      "https://a.example/\u009b",
      "https://ok.example/%1B"
    ])
    assert.deepEqual(urls, ["https://ok.example/%1B"])
  })

  it("rejects every non-http(s) scheme a peer could send (§35.S2)", () => {
    const urls = sanitizeRemoteOpenUrls([
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "chrome://settings",
      "chrome-extension://abcdefghijklmnopabcdefghijklmnop/options.html",
      "moz-extension://0f1e2d3c-4b5a-6978-8091-a2b3c4d5e6f7/page.html",
      "about:blank",
      "view-source:https://example.com/",
      "blob:https://example.com/uuid",
      "ftp://example.com/",
      "https://ok.example/"
    ])
    assert.deepEqual(urls, ["https://ok.example/"])
  })

  it("rejects control characters in group title", () => {
    assert.equal(sanitizeGroupTitle("ok"), "ok")
    assert.equal(sanitizeGroupTitle("bad\ntitle"), null)
    assert.equal(sanitizeGroupTitle(""), null)
  })

  it("strips one wrapping quote pair left by older picker titles", () => {
    assert.equal(sanitizeGroupTitle("'仕事'"), "仕事")
    assert.equal(sanitizeGroupTitle('"仕事"'), "仕事")
    assert.equal(sanitizeGroupTitle("don't"), "don't")
    assert.equal(sanitizeGroupTitle("''"), null)
  })

  it("accepts only chrome.tabGroups.Color enum values", () => {
    assert.equal(sanitizeGroupColor("blue"), "blue")
    assert.equal(sanitizeGroupColor("orange"), "orange")
    assert.equal(sanitizeGroupColor("navy"), null)
    assert.equal(sanitizeGroupColor(null), null)
  })
})
