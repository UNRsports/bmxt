import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  mergeSnapshotDocumentsForSearch,
  mergeSnapshotStoreFromDocuments
} from "../../../../shared/lib/features/snapshot/snapshot-merge.ts"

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

describe("snapshot search merge", () => {
  it("keeps the internal copy and adds bridge-only files", () => {
    const merged = mergeSnapshotDocumentsForSearch(
      [
        {
          meta: {
            id: "same",
            fileName: "same.md",
            title: "Internal",
            url: "https://example.com/same",
            savedAt: "2026-01-01T00:00:00.000Z"
          },
          markdown: "internal body",
          path: "same.md"
        }
      ],
      [
        {
          meta: {
            id: "same",
            fileName: "same.md",
            title: "Bridge",
            url: "https://example.com/same",
            savedAt: "2026-01-01T00:00:00.000Z"
          },
          markdown: "bridge body",
          path: "snapshots/same.md"
        },
        {
          meta: {
            id: "cli",
            fileName: "cli-only.md",
            title: "CLI",
            url: "https://example.com/cli",
            savedAt: "2026-01-02T00:00:00.000Z"
          },
          markdown: "cli only",
          path: "snapshots/cli-only.md"
        }
      ]
    )
    assert.equal(merged.length, 2)
    assert.equal(merged[0]?.markdown, "internal body")
    assert.equal(merged[1]?.meta.fileName, "cli-only.md")
  })
})
