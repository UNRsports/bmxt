import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildSnapshotWatchFileName, isSnapshotWatchFileName } from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import {
  buildSnapshotWatchCacheMarkdown,
  buildSnapshotWatchMarkdown,
  snapshotWatchCacheMarkdownBody,
  snapshotWatchMarkdownBody
} from "../../../../shared/lib/features/snapshot/snapshot-watch-markdown.ts"
import {
  snapshotWatchScrollMovedEnough,
  snapshotWatchTextFingerprint
} from "../../../../shared/lib/features/snapshot/snapshot-watch-scroll.ts"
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
  buildSnapshotWatchCacheFileName,
  isSnapshotWatchCacheFileName
} from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import {
  isListedSnapshotFileName,
  isSnapshotCacheRelPath,
  snapshotCacheRelPath
} from "../../../../shared/lib/features/snapshot/snapshot-bundle-layout.ts"
import { parseSnapshotWatchStore } from "../../../../shared/lib/features/snapshot/snapshot-watch-store.ts"
import { listInternalSnapshotDocuments } from "../../../../shared/lib/features/snapshot/snapshot-internal-store.ts"
import {
  mergeSnapshotDocumentsForSearch,
  mergeSnapshotStoreFromDocuments
} from "../../../../shared/lib/features/snapshot/snapshot-merge.ts"
import {
  isSnapshotWatchHelloRequest,
  isSnapshotWatchScanRequest
} from "../../../../shared/lib/features/snapshot/snapshot-watch-message.ts"
import { isSnapshotWatchCaptureMode } from "../../../../shared/lib/features/snapshot/snapshot-watch-title-mark.ts"

const sampleFacts = {
  probeOk: true as const,
  fullText: "hello",
  fullTextBytes: 5,
  scrollHeight: 800,
  clientHeight: 400,
  title: "Notes",
  url: "https://example.com/a",
  scrollTop: 0
}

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
  it("applies, strips, and restores old marks", () => {
    const marked = applySnapshotWatchTitleMark("Chat")
    assert.equal(marked, "[BMXt watch] Chat")
    assert.equal(stripSnapshotWatchTitleMark(marked), "Chat")
    assert.equal(stripSnapshotWatchTitleMark("[BMXt full] Chat"), "Chat")
    assert.equal(stripSnapshotWatchTitleMark("[BMXt view] Chat"), "Chat")
    assert.equal(applySnapshotWatchTitleMark("[BMXt full] Chat"), "[BMXt watch] Chat")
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
      title: "[BMXt watch] Notes",
      url: "https://example.com/notes",
      savedAt: "2026-12-26T00:00:00.000Z",
      bodyText: "hello"
    })
    assert.match(markdown, /watch: exact-url/)
    assert.match(markdown, /capture: body-diff/)
    assert.match(markdown, /title: "Notes"/)
    assert.equal(snapshotWatchMarkdownBody(markdown), "hello")
  })

  it("keeps cache files under snapshots/cache and out of the merged name", () => {
    const name = buildSnapshotWatchCacheFileName("https://example.com/a", "2026-12-28T00:00:00.000Z")
    assert.equal(isSnapshotWatchCacheFileName(name), true)
    assert.equal(isSnapshotWatchFileName(name), false)
    assert.equal(snapshotCacheRelPath(name), `snapshots/cache/${name}`)
    assert.equal(isSnapshotCacheRelPath(`snapshots/cache/${name}`), true)
    assert.equal(isSnapshotCacheRelPath(`snapshots/${name}`), false)
    const markdown = buildSnapshotWatchCacheMarkdown({
      url: "https://example.com/a",
      capturedAt: "2026-12-28T00:00:00.000Z",
      text: "full page text"
    })
    assert.match(markdown, /source: bmxt-watch-cache/)
    assert.equal(snapshotWatchCacheMarkdownBody(markdown), "full page text")
  })
})

describe("snapshot watch messages and fragments", () => {
  it("ignores a scan without measured facts", () => {
    assert.equal(
      isSnapshotWatchScanRequest({
        channel: "bmxt-snapshot-watch",
        op: "scan",
        url: "https://example.com/a",
        text: "hello"
      }),
      false
    )
  })

  it("accepts a scan with full-text facts", () => {
    assert.equal(
      isSnapshotWatchScanRequest({
        channel: "bmxt-snapshot-watch",
        op: "scan",
        url: "https://example.com/a",
        text: "hello",
        facts: sampleFacts
      }),
      true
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

  it("accepts legacy and current capture values", () => {
    assert.equal(isSnapshotWatchCaptureMode("viewport-stitch"), true)
    assert.equal(isSnapshotWatchCaptureMode("full-document"), true)
    assert.equal(isSnapshotWatchCaptureMode("body-diff"), true)
    assert.equal(isSnapshotWatchCaptureMode("other"), false)
  })

  it("loads legacy capture values as body-diff", () => {
    const store = parseSnapshotWatchStore({
      version: 1,
      entries: [
        {
          url: "https://example.com/a",
          fileName: "watch-example-com-abcd1234.md",
          title: "Notes",
          capture: "viewport-stitch",
          bodyText: "hello",
          lastFullText: "hello",
          lastFingerprint: "hello",
          updatedAt: "2026-12-28T00:00:00.000Z"
        }
      ]
    })
    assert.equal(store.entries[0]?.capture, "body-diff")
  })
})

describe("snapshot watch cache stays out of listings", () => {
  const cacheName = "watchcache-abcd1234-20261228000000.md"
  const mergedName = "watch-example-com-abcd1234.md"

  it("lists merged watch files and skips cache names", () => {
    assert.equal(isListedSnapshotFileName(mergedName), true)
    assert.equal(isListedSnapshotFileName(cacheName), false)
    assert.equal(isListedSnapshotFileName(`cache/${cacheName}`), false)
    assert.equal(isListedSnapshotFileName("index.json"), false)
  })

  it("keeps cache files out of internal search listings", () => {
    const docs = listInternalSnapshotDocuments({
      version: 1,
      entries: [
        {
          id: "merged",
          fileName: mergedName,
          title: "Merged",
          url: "https://example.com/a",
          savedAt: "2026-12-28T00:00:00.000Z"
        },
        {
          id: "cache",
          fileName: cacheName,
          title: "Cache",
          url: "https://example.com/a",
          savedAt: "2026-12-28T00:00:01.000Z"
        }
      ],
      files: {
        [mergedName]: "merged body",
        [cacheName]: "cache body"
      }
    })
    assert.equal(docs.length, 1)
    assert.equal(docs[0]?.meta.fileName, mergedName)
  })

  it("does not overlay cache files during snapshot reload", () => {
    const merged = mergeSnapshotStoreFromDocuments(
      {
        version: 1,
        entries: [
          {
            id: "merged",
            fileName: mergedName,
            title: "Merged",
            url: "https://example.com/a",
            savedAt: "2026-12-28T00:00:00.000Z"
          }
        ],
        files: { [mergedName]: "merged body" }
      },
      [
        {
          meta: {
            id: "cache",
            fileName: cacheName,
            title: "Cache",
            url: "https://example.com/a",
            savedAt: "2026-12-28T00:00:01.000Z"
          },
          markdown: "cache body"
        }
      ]
    )
    assert.equal(merged.files[mergedName], "merged body")
    assert.equal(merged.files[cacheName], undefined)
    assert.equal(merged.entries.length, 1)
  })

  it("does not add cache files to snapshot search merge", () => {
    const merged = mergeSnapshotDocumentsForSearch(
      [
        {
          meta: {
            id: "merged",
            fileName: mergedName,
            title: "Merged",
            url: "https://example.com/a",
            savedAt: "2026-12-28T00:00:00.000Z"
          },
          markdown: "merged body",
          path: mergedName
        }
      ],
      [
        {
          meta: {
            id: "cache",
            fileName: cacheName,
            title: "Cache",
            url: "https://example.com/a",
            savedAt: "2026-12-28T00:00:01.000Z"
          },
          markdown: "cache body",
          path: `snapshots/cache/${cacheName}`
        }
      ]
    )
    assert.equal(merged.length, 1)
    assert.equal(merged[0]?.meta.fileName, mergedName)
  })
})
