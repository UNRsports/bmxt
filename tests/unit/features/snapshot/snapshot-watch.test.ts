import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildSnapshotWatchFileName, isSnapshotWatchFileName } from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import { buildSnapshotWatchMarkdown, snapshotWatchMarkdownBody } from "../../../../shared/lib/features/snapshot/snapshot-watch-markdown.ts"
import {
  snapshotWatchScrollMovedEnough,
  snapshotWatchTextFingerprint
} from "../../../../shared/lib/features/snapshot/snapshot-watch-scroll.ts"
import {
  joinSnapshotWatchTextRuns,
  snapshotWatchMountedCaptureText
} from "../../../../shared/lib/features/snapshot/snapshot-watch-capture.ts"
import {
  buildSnapshotWatchFragmentRelPath,
  isSnapshotWatchSearchExcludedPath
} from "../../../../shared/lib/features/snapshot/snapshot-watch-cache-path.ts"
import {
  SNAPSHOT_WATCH_GAP_LINE,
  collapseSnapshotWatchDuplicateBlocks,
  snapshotWatchLinesDisappeared,
  splitSnapshotWatchRestartedRuns,
  stitchSnapshotWatchText
} from "../../../../shared/lib/features/snapshot/snapshot-watch-stitch.ts"
import { mergeSnapshotStoreFromDocuments } from "../../../../shared/lib/features/snapshot/snapshot-merge.ts"
import {
  applySnapshotWatchTitleMark,
  stripSnapshotWatchTitleMark
} from "../../../../shared/lib/features/snapshot/snapshot-watch-title-mark.ts"
import {
  normalizeSnapshotWatchUrl,
  snapshotWatchUrlsEqual
} from "../../../../shared/lib/features/snapshot/snapshot-watch-url.ts"
import {
  buildSnapshotWatchFragmentFileName,
  buildSnapshotWatchFragmentMarkdown,
  isSnapshotWatchFragmentFileName
} from "../../../../shared/lib/features/snapshot/snapshot-watch-fragments.ts"
import {
  isSnapshotWatchHelloRequest,
  isSnapshotWatchScanRequest
} from "../../../../shared/lib/features/snapshot/snapshot-watch-message.ts"
import { snapshotWatchRectInVisibleRange } from "../../../../shared/lib/features/snapshot/snapshot-watch-viewport.ts"

describe("normalizeSnapshotWatchUrl", () => {
  it("keeps origin path search and hash", () => {
    assert.equal(
      normalizeSnapshotWatchUrl("https://Example.com/chat/1?x=1#tail"),
      "https://example.com/chat/1?x=1#tail"
    )
  })

  it("rejects non-https and different paths", () => {
    assert.equal(normalizeSnapshotWatchUrl("http://example.com/a"), null)
    assert.equal(
      snapshotWatchUrlsEqual("https://example.com/a", "https://example.com/b"),
      false
    )
    assert.equal(
      snapshotWatchUrlsEqual("https://example.com/a", "https://example.com/a"),
      true
    )
  })
})

describe("snapshot watch title marks", () => {
  it("applies, strips, and restores", () => {
    const marked = applySnapshotWatchTitleMark("Chat", "viewport-stitch")
    assert.equal(marked, "[BMXt view] Chat")
    assert.equal(stripSnapshotWatchTitleMark(marked), "Chat")
    assert.equal(applySnapshotWatchTitleMark(marked, "full-document"), "[BMXt full] Chat")
  })
})

describe("snapshot watch stitch", () => {
  it("appends only the overlapping suffix", () => {
    const merged = stitchSnapshotWatchText("alpha\nbravo\ncharlie", "bravo\ncharlie\ndelta")
    assert.equal(merged, "alpha\nbravo\ncharlie\ndelta")
  })

  it("prepends when the user scrolls upward", () => {
    const merged = stitchSnapshotWatchText("charlie\ndelta", "alpha\nbravo\ncharlie")
    assert.equal(merged, "alpha\nbravo\ncharlie\ndelta")
  })

  it("does not duplicate a contained fragment", () => {
    const merged = stitchSnapshotWatchText("alpha\nbravo\ncharlie", "bravo\ncharlie")
    assert.equal(merged, "alpha\nbravo\ncharlie")
  })

  it("inserts a gap when there is no overlap", () => {
    const merged = stitchSnapshotWatchText("alpha\nbravo", "zulu\nyankee")
    assert.equal(merged, `alpha\nbravo\n${SNAPSHOT_WATCH_GAP_LINE}\nzulu\nyankee`)
  })

  it("does not re-append a later scan of the same conversation", () => {
    const first =
      "user asked about snapshot watch and local markdown logs. Gemini replied that the design keeps chats as local files. composer draft one"
    const second =
      "user asked about snapshot watch and local markdown logs. Gemini replied that the design keeps chats as local files. composer draft two is longer"
    const merged = stitchSnapshotWatchText(first, second)
    assert.equal(merged, second)
    assert.equal(merged.includes("composer draft one"), false)
  })

  it("joins a later viewport that starts inside the archive", () => {
    const archive =
      "first user message about snapshot watch. first assistant answer about local markdown logs and search."
    const later =
      "first assistant answer about local markdown logs and search. second user message about watchMode."
    const merged = stitchSnapshotWatchText(archive, later)
    assert.equal(merged.includes("first user message about snapshot watch."), true)
    assert.equal(merged.includes("second user message about watchMode."), true)
    assert.equal(merged.includes(SNAPSHOT_WATCH_GAP_LINE), false)
    const firstIndex = merged.indexOf("first assistant answer about local markdown logs and search.")
    const secondIndex = merged.indexOf(
      "first assistant answer about local markdown logs and search.",
      firstIndex + 1
    )
    assert.equal(secondIndex, -1)
  })

  it("collapses gap-separated repeats of the same conversation", () => {
    const block =
      "user asked about snapshot watch and local markdown logs. Gemini replied that the design keeps chats as local files."
    const duplicated = `${block}\n${SNAPSHOT_WATCH_GAP_LINE}\n${block} plus a later user line`
    const collapsed = collapseSnapshotWatchDuplicateBlocks(duplicated)
    assert.equal(collapsed.includes(SNAPSHOT_WATCH_GAP_LINE), false)
    assert.equal(collapsed.includes("plus a later user line"), true)
    const firstIndex = collapsed.indexOf("user asked about snapshot watch")
    const secondIndex = collapsed.indexOf("user asked about snapshot watch", firstIndex + 1)
    assert.equal(secondIndex, -1)
  })

  it("splits a capture that jumps back to its opening turn", () => {
    const opening = "first user message about snapshot watch and local markdown logs"
    const later = "later user message about pnpm run verify and the published article"
    const jumped = `${later}\n${opening}`
    const runs = splitSnapshotWatchRestartedRuns(jumped, opening)
    assert.equal(runs.length, 2)
    const merged = stitchSnapshotWatchText(opening, jumped)
    assert.equal(merged.indexOf(opening) < merged.indexOf(later), true)
    assert.equal(merged.indexOf(opening, merged.indexOf(opening) + 1), -1)
  })

  it("orders mounted text runs by visual position", () => {
    const text = joinSnapshotWatchTextRuns([
      { top: 80, left: 0, index: 1, text: "later turn" },
      { top: 10, left: 0, index: 0, text: "earlier turn" }
    ])
    assert.equal(text, "earlier turn\nlater turn")
  })

  it("keeps a newer internal snapshot when disk reload is older", () => {
    const merged = mergeSnapshotStoreFromDocuments(
      {
        version: 1,
        entries: [
          {
            id: "watch-1",
            fileName: "watch-gemini-google-com-9cbd6af2.md",
            title: "BMXt",
            url: "https://gemini.google.com/app/c1d7e76d43be0841",
            savedAt: "2026-12-26T14:12:33.642Z"
          }
        ],
        files: {
          "watch-gemini-google-com-9cbd6af2.md": "newer internal body with later phrase"
        }
      },
      [
        {
          meta: {
            id: "watch-1",
            fileName: "watch-gemini-google-com-9cbd6af2.md",
            title: "BMXt",
            url: "https://gemini.google.com/app/c1d7e76d43be0841",
            savedAt: "2026-12-26T14:09:31.554Z"
          },
          markdown: "older disk body"
        }
      ]
    )
    assert.equal(
      merged.files["watch-gemini-google-com-9cbd6af2.md"],
      "newer internal body with later phrase"
    )
    assert.equal(merged.entries[0]?.savedAt, "2026-12-26T14:12:33.642Z")
  })

  it("detects disappeared full-document lines", () => {
    const previous = "message one from the log\nmessage two from the log\nmessage three from the log\nmessage four from the log"
    const next = "sidebar only"
    assert.equal(snapshotWatchLinesDisappeared(previous, next), true)
    assert.equal(snapshotWatchLinesDisappeared(previous, previous), false)
  })
})

describe("snapshot watch scroll threshold", () => {
  it("requires about half a viewport", () => {
    assert.equal(snapshotWatchScrollMovedEnough(0, 100, 400), false)
    assert.equal(snapshotWatchScrollMovedEnough(0, 200, 400), true)
  })

  it("fingerprints collapsed whitespace", () => {
    assert.equal(snapshotWatchTextFingerprint("a   b\n"), "a b")
  })
})

describe("snapshot watch file and markdown", () => {
  it("builds a stable watch file name", () => {
    const name = buildSnapshotWatchFileName("https://chatgpt.com/c/abc")
    assert.equal(isSnapshotWatchFileName(name), true)
    assert.equal(name, buildSnapshotWatchFileName("https://chatgpt.com/c/abc"))
  })

  it("writes watch frontmatter without a title mark", () => {
    const markdown = buildSnapshotWatchMarkdown({
      title: "[BMXt full] Notes",
      url: "https://example.com/notes",
      savedAt: "2026-12-26T00:00:00.000Z",
      capture: "full-document",
      bodyText: "hello"
    })
    assert.match(markdown, /watch: exact-url/)
    assert.match(markdown, /capture: full-document/)
    assert.match(markdown, /title: "Notes"/)
    assert.equal(snapshotWatchMarkdownBody(markdown), "hello")
  })
})

describe("snapshot watch viewport range", () => {
  it("keeps a box that intersects the viewport and scroller", () => {
    const visible = snapshotWatchRectInVisibleRange(
      { top: 10, right: 80, bottom: 40, left: 10, width: 70, height: 30 },
      400,
      300,
      { top: 0, right: 400, bottom: 300, left: 0, width: 400, height: 300 }
    )
    assert.equal(visible, true)
  })

  it("drops a box outside the viewport", () => {
    const visible = snapshotWatchRectInVisibleRange(
      { top: 400, right: 80, bottom: 440, left: 10, width: 70, height: 40 },
      400,
      300,
      null
    )
    assert.equal(visible, false)
  })

  it("drops a box outside the inner scroller", () => {
    const visible = snapshotWatchRectInVisibleRange(
      { top: 10, right: 80, bottom: 40, left: 10, width: 70, height: 30 },
      400,
      300,
      { top: 80, right: 200, bottom: 220, left: 40, width: 160, height: 140 }
    )
    assert.equal(visible, false)
  })
})

describe("snapshot watch messages and fragments", () => {
  it("ignores a scan without measured facts", () => {
    assert.equal(
      isSnapshotWatchScanRequest({
        channel: "bmxt-snapshot-watch",
        op: "scan",
        url: "https://example.com/a",
        mode: "viewport-stitch",
        text: "hello"
      }),
      false
    )
  })

  it("accepts a hello URL without reading a body", () => {
    assert.equal(
      isSnapshotWatchHelloRequest({
        channel: "bmxt-snapshot-watch",
        op: "hello",
        url: "https://example.com/a"
      }),
      true
    )
  })

  it("keeps fragment files out of the merged watch name", () => {
    const name = buildSnapshotWatchFragmentFileName("https://example.com/a", "2026-12-26T00:00:00.000Z")
    assert.equal(isSnapshotWatchFragmentFileName(name), true)
    assert.equal(isSnapshotWatchFileName(name), false)
    const markdown = buildSnapshotWatchFragmentMarkdown({
      url: "https://example.com/a",
      capturedAt: "2026-12-26T00:00:00.000Z",
      scrollTop: 120,
      text: "visible line"
    })
    assert.match(markdown, /source: bmxt-watch-fragment/)
    assert.match(markdown, /visible line/)
  })
})

describe("snapshot watch mounted capture and cache path", () => {
  it("prefers mounted document text over the viewport slice", () => {
    const text = snapshotWatchMountedCaptureText({
      fullText: "offscreen history\nvisible line",
      viewportText: "visible line"
    })
    assert.equal(text, "offscreen history\nvisible line")
  })

  it("falls back to viewport text when mounted text is empty", () => {
    const text = snapshotWatchMountedCaptureText({
      fullText: "   ",
      viewportText: "visible line"
    })
    assert.equal(text, "visible line")
  })

  it("keeps cache files under watch-cache and out of search names", () => {
    const rel = buildSnapshotWatchFragmentRelPath(
      "https://gemini.google.com/app/c1d7e76d43be0841",
      "watchfrag-9cbd6af2-20261226121012348.md"
    )
    assert.match(rel, /^watch-cache\/[0-9a-f]{8}\/watchfrag-/)
    assert.equal(isSnapshotWatchSearchExcludedPath(rel, "watchfrag-9cbd6af2-20261226121012348.md"), true)
    assert.equal(isSnapshotWatchSearchExcludedPath("watch-gemini-google-com-9cbd6af2.md", "watch-gemini-google-com-9cbd6af2.md"), false)
  })
})
