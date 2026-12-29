import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  isSnapshotWatchEntryActive,
  parseSnapshotWatchStore
} from "../../../../shared/lib/features/snapshot/snapshot-watch-store.ts"

describe("paused snapshot watch entries", () => {
  it("treats an unknown capture as paused so -watch can replace it", () => {
    const store = parseSnapshotWatchStore({
      version: 1,
      entries: [
        {
          url: "https://example.com/chat",
          fileName: "watch-legacy.md",
          title: "chat",
          capture: "legacy",
          bodyText: "old",
          lastFullText: "old",
          lastFingerprint: "fp",
          updatedAt: "2026-01-01T00:00:00.000Z"
        }
      ]
    })
    assert.equal(store.entries.length, 1)
    const entry = store.entries[0]
    assert.ok(entry !== undefined)
    assert.equal(isSnapshotWatchEntryActive(entry), false)
    assert.equal(entry.fileName, "watch-legacy.md")
  })
})
