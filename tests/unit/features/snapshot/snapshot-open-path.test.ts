import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  isSafeSnapshotPath,
  snapshotMarkdownFileName,
  snapshotPathsMatch
} from "../../../../shared/lib/features/snapshot/snapshot-open-path.ts"
import { buildSnapshotOpenCommandLine } from "../../../../shared/lib/features/picker/build-picker-command-line.ts"
import type { PickerEntry } from "../../../../shared/lib/features/side-picker/model/picker-entry.ts"

describe("snapshot open path", () => {
  it("rejects parent segments and absolute paths", () => {
    assert.equal(isSafeSnapshotPath("../x.md"), false)
    assert.equal(isSafeSnapshotPath("/tmp/x.md"), false)
    assert.equal(isSafeSnapshotPath("note.md"), true)
    assert.equal(isSafeSnapshotPath("bridge/firefox/snapshots/note.md"), true)
  })

  it("matches local bridge relative paths with CLI peer paths", () => {
    assert.equal(
      snapshotPathsMatch("bridge", "bridge/firefox/snapshots/note.md", "snapshots/note.md"),
      true
    )
    assert.equal(snapshotPathsMatch("internal", "note.md", "note.md"), true)
  })

  it("extracts a snapshot Markdown file name from store paths", () => {
    assert.equal(snapshotMarkdownFileName("note.md"), "note.md")
    assert.equal(snapshotMarkdownFileName("snapshots/note.md"), "note.md")
    assert.equal(
      snapshotMarkdownFileName("bridge/firefox/snapshots/note.md"),
      "note.md"
    )
    assert.equal(snapshotMarkdownFileName("snapshots/index.json"), null)
    assert.equal(snapshotMarkdownFileName("../note.md"), null)
  })
})

describe("buildSnapshotOpenCommandLine", () => {
  it("builds typed snapshot open lines from store and path", () => {
    const entry: PickerEntry = {
      id: "s1",
      source: "snapshot",
      title: "Saved",
      url: "https://example.com",
      meta: { store: "internal", path: "note.md" }
    }
    assert.equal(
      buildSnapshotOpenCommandLine(entry, "url"),
      "snapshot --open-url --store internal --path note.md"
    )
    assert.equal(
      buildSnapshotOpenCommandLine(entry, "file"),
      "snapshot --open-file --store internal --path note.md"
    )
  })
})
