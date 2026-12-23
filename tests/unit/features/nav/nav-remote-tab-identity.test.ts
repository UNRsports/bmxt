import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  NAV_REMOTE_TAB_URL_MEMORY_MAX,
  evaluateRemoteTabCheck,
  isRemoteTabUrlDrift,
  normalizeRemoteTabUrlMemory,
  rememberRemoteTabUrl,
  remoteTabMemoryKey,
  sanitizeRemoteLogText
} from "../../../../shared/lib/features/nav/nav-remote-tab-identity.ts"

describe("isRemoteTabUrlDrift", () => {
  it("ignores the fragment only", () => {
    assert.equal(isRemoteTabUrlDrift("https://a.example/p?q=1#top", "https://a.example/p?q=1#end"), false)
  })

  it("detects path, query, and origin changes", () => {
    assert.equal(isRemoteTabUrlDrift("https://a.example/p", "https://a.example/q"), true)
    assert.equal(isRemoteTabUrlDrift("https://a.example/p?q=1", "https://a.example/p?q=2"), true)
    assert.equal(isRemoteTabUrlDrift("https://a.example/p", "https://b.example/p"), true)
  })

  it("treats percent-encoded and decoded forms of the same URL as equal", () => {
    assert.equal(
      isRemoteTabUrlDrift(
        "https://ja.wikipedia.org/wiki/%E6%97%A5%E6%9C%AC",
        "https://ja.wikipedia.org/wiki/日本"
      ),
      false
    )
  })
})

describe("evaluateRemoteTabCheck", () => {
  const found = { ok: true as const, tab: { title: "Wiki", url: "https://w.example/a" } }

  it("does not warn on the first visit", () => {
    const check = evaluateRemoteTabCheck(found, null)
    assert.equal(check.kind, "found")
    assert.equal(check.kind === "found" ? check.drift : true, false)
  })

  it("warns when the stored URL differs, regardless of title", () => {
    const check = evaluateRemoteTabCheck(found, { url: "https://w.example/b", at: 1 })
    assert.equal(check.kind === "found" ? check.drift : false, true)
  })

  it("does not use the title for drift", () => {
    const retitled = { ok: true as const, tab: { title: "Changed title", url: "https://w.example/a" } }
    const check = evaluateRemoteTabCheck(retitled, { url: "https://w.example/a", at: 1 })
    assert.equal(check.kind === "found" ? check.drift : true, false)
  })

  it("skips drift when the peer omitted the URL", () => {
    const noUrl = { ok: true as const, tab: { title: "x", url: null } }
    const check = evaluateRemoteTabCheck(noUrl, { url: "https://w.example/a", at: 1 })
    assert.equal(check.kind === "found" ? check.drift : true, false)
  })

  it("reports missing tabs and lookup failures", () => {
    assert.equal(evaluateRemoteTabCheck({ ok: true, tab: null }, null).kind, "missing")
    assert.equal(evaluateRemoteTabCheck({ ok: false, detail: "timeout" }, null).kind, "lookup_failed")
  })
})

describe("remote tab URL memory", () => {
  it("builds keys only from valid device and tab ids", () => {
    assert.equal(remoteTabMemoryKey("dev", 11), "dev\n11")
    assert.equal(remoteTabMemoryKey("", 11), null)
    assert.equal(remoteTabMemoryKey("dev", -1), null)
    assert.equal(remoteTabMemoryKey("a\nb", 1), null)
  })

  it("drops malformed stored entries", () => {
    const memory = normalizeRemoteTabUrlMemory({
      "dev\n1": { url: "https://ok.example/", at: 5 },
      "dev\n2": { url: 42, at: 5 },
      nokey: { url: "https://x.example/", at: 5 },
      "dev\n3": { url: "https://x.example/", at: "late" }
    })
    assert.deepEqual(Object.keys(memory), ["dev\n1"])
    assert.deepEqual(normalizeRemoteTabUrlMemory([1, 2]), {})
  })

  it("evicts the oldest entries past the cap", () => {
    let memory = {}
    for (let i = 0; i < NAV_REMOTE_TAB_URL_MEMORY_MAX + 5; i += 1) {
      memory = rememberRemoteTabUrl(memory, `dev\n${i}`, `https://e.example/${i}`, i)
    }
    const keys = Object.keys(memory)
    assert.equal(keys.length, NAV_REMOTE_TAB_URL_MEMORY_MAX)
    assert.equal(keys.includes("dev\n0"), false)
    assert.equal(keys.includes(`dev\n${NAV_REMOTE_TAB_URL_MEMORY_MAX + 4}`), true)
  })
})

describe("sanitizeRemoteLogText", () => {
  it("strips control and bidi-override characters and clips", () => {
    assert.equal(sanitizeRemoteLogText("a\nb\u202Ec", 10), "a b c")
    assert.equal(sanitizeRemoteLogText("abcdef", 3), "abc…")
  })
})
