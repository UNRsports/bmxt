import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { mergeSnapshotStoreFromDocuments } from "../../../../shared/lib/features/snapshot/snapshot-merge.ts"

describe("snapshot reload merge", () => {
  it("keeps internal snapshots that are missing on disk", () => {
    const merged = mergeSnapshotStoreFromDocuments(
      {
        version: 1,
        entries: [
          {
            id: "keep",
            fileName: "keep.md",
            title: "Keep",
            url: "https://example.com/keep",
            savedAt: "2026-01-01T00:00:00.000Z"
          }
        ],
        files: { "keep.md": "internal keep" }
      },
      [
        {
          meta: {
            id: "disk",
            fileName: "disk.md",
            title: "Disk",
            url: "https://example.com/disk",
            savedAt: "2026-01-02T00:00:00.000Z"
          },
          markdown: "from disk"
        }
      ]
    )
    assert.equal(merged.files["keep.md"], "internal keep")
    assert.equal(merged.files["disk.md"], "from disk")
    assert.equal(merged.entries.length, 2)
  })

  it("does not wipe the internal store when disk listing is empty", () => {
    const merged = mergeSnapshotStoreFromDocuments(
      {
        version: 1,
        entries: [
          {
            id: "keep",
            fileName: "keep.md",
            title: "Keep",
            url: "https://example.com/keep",
            savedAt: "2026-01-01T00:00:00.000Z"
          }
        ],
        files: { "keep.md": "internal keep" }
      },
      []
    )
    assert.equal(merged.entries.length, 1)
    assert.equal(merged.files["keep.md"], "internal keep")
  })
})
