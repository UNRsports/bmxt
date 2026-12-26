import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  organizeSearchHits,
  searchHitAbsolutePath,
  snapshotAbsolutePath,
  webAbsolutePath
} from "../../../../shared/lib/features/search/search-hit-identity.ts"
import type { PickerEntry } from "../../../../shared/lib/features/side-picker/model/picker-entry.ts"

describe("search hit identity", () => {
  it("keeps query on the web absolute path and drops the hash", () => {
    assert.equal(
      webAbsolutePath("https://Example.com/news/1?utm_source=foo#top"),
      "https://example.com/news/1?utm_source=foo"
    )
  })

  it("uses a snapshot file path rather than the origin https URL", () => {
    const entry: PickerEntry = {
      id: "snap-1",
      source: "snapshot",
      title: "BMXt - Google Gemini",
      url: "https://gemini.google.com/app/c1",
      meta: { path: "note.md", store: "internal" }
    }
    assert.equal(searchHitAbsolutePath(entry), snapshotAbsolutePath("internal", "note.md"))
    assert.equal(searchHitAbsolutePath(entry).startsWith("https://"), false)
  })

  it("keeps history, bookmark, and page rows separate for the same URL", () => {
    const organized = organizeSearchHits([
      {
        id: "h1",
        source: "history",
        title: "Docs",
        url: "https://example.com/docs",
        meta: { lastVisitTime: "100" }
      },
      {
        id: "b1",
        source: "bookmark",
        title: "Docs bookmark",
        url: "https://example.com/docs",
        meta: { bookmarkId: "10", dateAdded: "50" }
      },
      {
        id: "p1",
        source: "page",
        title: "Docs",
        url: "https://example.com/docs",
        tabId: 9
      }
    ])
    assert.equal(organized.length, 3)
    assert.deepEqual(
      organized.map((entry) => entry.source),
      ["page", "history", "bookmark"]
    )
  })

  it("keeps two bookmarks of the same URL as separate instances", () => {
    const organized = organizeSearchHits([
      {
        id: "b1",
        source: "bookmark",
        title: "Work",
        url: "https://example.com/app",
        meta: { bookmarkId: "1", dateAdded: "10" }
      },
      {
        id: "b2",
        source: "bookmark",
        title: "Home",
        url: "https://example.com/app",
        meta: { bookmarkId: "2", dateAdded: "20" }
      }
    ])
    assert.equal(organized.length, 2)
    assert.equal(organized[0]!.meta?.bookmarkId, "1")
    assert.equal(organized[1]!.meta?.bookmarkId, "2")
  })
})
