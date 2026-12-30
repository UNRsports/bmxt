import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { buildSearchListResult } from "../../../../shared/lib/features/search/search-list-result.ts"
import type { PickerEntry } from "../../../../shared/lib/features/side-picker/model/picker-entry.ts"

describe("buildSearchListResult", () => {
  it("maps picker entries to search.hit records", () => {
    const entries: PickerEntry[] = [
      {
        id: "history-0",
        source: "history",
        title: "Example",
        url: "https://example.com/"
      }
    ]
    const result = buildSearchListResult(entries, "ex")
    assert.equal(result.schema, "bmxt-list/1")
    assert.equal(result.command, "search")
    assert.equal(result.records.length, 1)
    assert.equal(result.records[0]!.kind, "search.hit")
    assert.equal(result.records[0]!.fields.source, "history")
    assert.match(result.records[0]!.display?.label ?? "", /Example/)
    assert.match(result.records[0]!.display?.label ?? "", /^\[history\]/)
  })

  it("embeds emoji legend when mode is emoji", () => {
    const entries: PickerEntry[] = [
      {
        id: "history-0",
        source: "history",
        title: "Example",
        url: "https://example.com/"
      }
    ]
    const result = buildSearchListResult(entries, "ex", [], "emoji")
    assert.match(result.records[0]!.display?.label ?? "", /^\[⏱️\]/)
  })

  it("keeps adapter notice lines when there are no openable hits", () => {
    const result = buildSearchListResult([], "privacy", [
      "(no history matches — pattern is case-insensitive substring, or empty pattern for all)",
      "(no bookmark matches — pattern is case-insensitive substring, or empty pattern for all)"
    ])
    assert.equal(result.records.length, 2)
    assert.equal(result.records[0]!.fields.source, "notice")
    assert.match(result.records[0]!.display?.label ?? "", /no history matches/)
  })

  it("prepends leading adapter notices when hits exist", () => {
    const entries: PickerEntry[] = [
      {
        id: "history-0",
        source: "history",
        title: "Example",
        url: "https://example.com/"
      }
    ]
    const result = buildSearchListResult(entries, "", [
      "By design, listing history without a keyword is limited.",
      "[history]",
      "title: Example",
      "url: https://example.com/",
      ""
    ])
    assert.equal(result.records.length, 2)
    assert.equal(result.records[0]!.fields.source, "notice")
    assert.equal(result.records[1]!.fields.source, "history")
    assert.equal(result.records[1]!.fields.index, 2)
  })

  it("serializes pageMatchesJson for picker detail / highlight round-trip", () => {
    const entries: PickerEntry[] = [
      {
        id: "page-1",
        source: "page",
        title: "Doc",
        url: "https://example.com/doc",
        tabId: 4,
        windowId: 1,
        pageMatches: [{ lineNo: 3, snippet: "hello needle here", occurrence: 0, globalOccurrence: 0 }]
      }
    ]
    const result = buildSearchListResult(entries, "needle")
    assert.equal(result.records[0]!.fields.hitCount, 1)
    assert.equal(result.records[0]!.fields.windowId, 1)
    assert.equal(typeof result.records[0]!.fields.pageMatchesJson, "string")
    assert.match(String(result.records[0]!.fields.pageMatchesJson), /hello needle here/)
  })

  it("keeps snapshot path and store on the list record", () => {
    const entries: PickerEntry[] = [
      {
        id: "snapshot-1",
        source: "snapshot",
        title: "BMXt - Google Gemini",
        url: "https://gemini.google.com/app/c1",
        meta: {
          path: "2026-12-26-bmxt-google-gemini.md",
          store: "internal"
        }
      }
    ]
    const result = buildSearchListResult(entries, "著者フォロー")
    assert.equal(result.records[0]!.fields.source, "snapshot")
    assert.equal(result.records[0]!.fields.path, "2026-12-26-bmxt-google-gemini.md")
    assert.equal(result.records[0]!.fields.store, "internal")
    assert.equal(
      result.records[0]!.fields.absolutePath,
      "snapshot://internal/2026-12-26-bmxt-google-gemini.md"
    )
    assert.match(result.records[0]!.display?.label ?? "", /^\[snapshot\]/)
  })
})

