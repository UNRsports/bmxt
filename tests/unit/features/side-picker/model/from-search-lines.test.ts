import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { pickerEntriesFromSearchLines } from "../../../../../shared/lib/features/side-picker/model/from-search-lines.ts"

describe("pickerEntriesFromSearchLines", () => {
  it("parses a history block", () => {
    const entries = pickerEntriesFromSearchLines([
      "[history]",
      "title: Example",
      "url: https://example.com",
      ""
    ])
    assert.equal(entries.length, 1)
    assert.equal(entries[0]!.url, "https://example.com")
    assert.equal(entries[0]!.title, "Example")
    assert.equal(entries[0]!.source, "history")
  })

  it("skips blocks without http(s) url", () => {
    const entries = pickerEntriesFromSearchLines([
      "[bookmark]",
      "title: No URL",
      ""
    ])
    assert.equal(entries.length, 0)
  })

  it("keeps history and bookmark rows separate when the URL matches", () => {
    const entries = pickerEntriesFromSearchLines([
      "[history]",
      "title: Example",
      "url: https://example.com/",
      "lastVisitTime: 100",
      "",
      "[bookmark]",
      "title: Example bookmark",
      "url: https://example.com",
      "bookmarkId: 7",
      "dateAdded: 50",
      ""
    ])
    assert.equal(entries.length, 2)
    assert.equal(entries[0]!.source, "history")
    assert.equal(entries[1]!.source, "bookmark")
    assert.equal(entries[1]!.meta?.bookmarkId, "7")
    assert.equal(entries[1]!.title, "Example bookmark")
  })

  it("keeps history and page rows separate for the same URL", () => {
    const entries = pickerEntriesFromSearchLines([
      "[history]",
      "title: Docs",
      "url: https://example.com/docs",
      "",
      "[page]",
      "tabId: 9",
      "windowId: 2",
      "title: Docs",
      "url: https://example.com/docs",
      "match: L3: search term",
      ""
    ])
    assert.equal(entries.length, 2)
    assert.equal(entries[0]!.source, "page")
    assert.equal(entries[0]!.tabId, 9)
    assert.equal(entries[0]!.pageMatches?.length, 1)
    assert.equal(entries[1]!.source, "history")
  })

  it("keeps query strings as distinct web absolute paths", () => {
    const entries = pickerEntriesFromSearchLines([
      "[history]",
      "title: Article",
      "url: https://example.com/news/1",
      "",
      "[page]",
      "tabId: 3",
      "windowId: 1",
      "title: Article",
      "url: https://example.com/news/1?utm_source=foo",
      "match: L0: Article headline with ベンチ",
      ""
    ])
    assert.equal(entries.length, 2)
    assert.equal(entries[0]!.meta?.absolutePath, "https://example.com/news/1")
    assert.equal(entries[1]!.meta?.absolutePath, "https://example.com/news/1?utm_source=foo")
  })

  it("keeps snapshot and page rows separate when the URL matches", () => {
    const entries = pickerEntriesFromSearchLines([
      "[page]",
      "tabId: 4",
      "windowId: 1",
      "title: BMXt - Google Gemini",
      "url: https://gemini.google.com/app/c1",
      "match: L3: 著者フォロー",
      "",
      "[snapshot]",
      "title: BMXt - Google Gemini",
      "path: 2026-12-26-bmxt-google-gemini.md",
      "store: internal",
      "url: https://gemini.google.com/app/c1",
      "match: L8: 著者フォロー",
      ""
    ])
    assert.equal(entries.length, 2)
    const page = entries.find((entry) => entry.source === "page")
    const snapshot = entries.find((entry) => entry.source === "snapshot")
    assert.equal(page?.tabId, 4)
    assert.equal(snapshot?.meta?.path, "2026-12-26-bmxt-google-gemini.md")
    assert.equal(snapshot?.meta?.store, "internal")
  })

  it("groups page matches per tab with tabId", () => {
    const entries = pickerEntriesFromSearchLines([
      "[page]",
      "tabId: 42",
      "windowId: 7",
      "title: Login",
      "url: https://example.com/app",
      "match: L10: please ログイン here",
      "match: L22: ログイン form",
      ""
    ])
    assert.equal(entries.length, 1)
    assert.equal(entries[0]!.tabId, 42)
    assert.equal(entries[0]!.windowId, 7)
    assert.equal(entries[0]!.pageMatches?.length, 2)
    assert.equal(entries[0]!.pageMatches![0]!.lineNo, 10)
    assert.equal(entries[0]!.pageMatches![1]!.occurrence, 0)
  })
})
