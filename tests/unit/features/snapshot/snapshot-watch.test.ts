import { SNAPSHOT_WATCH_CAPTURE_MAX_BYTES } from "../../../../shared/lib/features/snapshot/snapshot-spec.gen.ts"
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildSnapshotWatchCacheFileName,
  buildSnapshotWatchFileName,
  isCurrentSnapshotWatchCacheFileName,
  isSnapshotWatchCacheFileName,
  isSnapshotWatchFileName
} from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import {
  buildSnapshotWatchCacheMarkdown,
  buildSnapshotWatchMarkdown,
  resumableSnapshotWatchBody,
  snapshotWatchCacheMarkdownBody,
  snapshotWatchMarkdownBody
} from "../../../../shared/lib/features/snapshot/snapshot-watch-markdown.ts"
import { snapshotWatchTextFingerprint } from "../../../../shared/lib/features/snapshot/snapshot-watch-scroll.ts"
import {
  applySnapshotWatchTitleMark,
  isSnapshotWatchCaptureMode,
  stripSnapshotWatchTitleMark
} from "../../../../shared/lib/features/snapshot/snapshot-watch-title-mark.ts"
import {
  normalizeSnapshotWatchUrl,
  snapshotWatchUrlsEqual
} from "../../../../shared/lib/features/snapshot/snapshot-watch-url.ts"
import {
  hasUnknownSnapshotIndexVersion,
  hasUnknownSnapshotStoreVersion,
  isListedSnapshotFileName,
  isSnapshotCacheRelPath,
  snapshotCacheRelPath
} from "../../../../shared/lib/features/snapshot/snapshot-bundle-layout.ts"
import {
  isSnapshotWatchEntryActive,
  parseSnapshotWatchStore,
  removeSnapshotWatchEntry,
  snapshotWatchFileNames
} from "../../../../shared/lib/features/snapshot/snapshot-watch-store.ts"
import { trimSnapshotWatchCacheFiles } from "../../../../shared/lib/features/snapshot/snapshot-watch-cache-limit.ts"
import {
  listInternalSnapshotDocuments,
  trimInternalStoreToCap
} from "../../../../shared/lib/features/snapshot/snapshot-internal-store.ts"
import {
  mergeSnapshotDocumentsForSearch,
  mergeSnapshotStoreFromDocuments
} from "../../../../shared/lib/features/snapshot/snapshot-merge.ts"
import {
  isSnapshotWatchHelloRequest,
  isSnapshotWatchScanRequest
} from "../../../../shared/lib/features/snapshot/snapshot-watch-message.ts"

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
  it("applies and strips the watch mark", () => {
    const marked = applySnapshotWatchTitleMark("Chat")
    assert.equal(marked, "[BMXt watch] Chat")
    assert.equal(stripSnapshotWatchTitleMark(marked), "Chat")
    assert.equal(applySnapshotWatchTitleMark(marked), "[BMXt watch] Chat")
  })
})

describe("snapshot watch fingerprint", () => {
  it("fingerprints collapsed whitespace", () => {
    assert.equal(snapshotWatchTextFingerprint("a   b\n"), "a b")
  })
})

describe("snapshot watch file and markdown", () => {
  it("builds a stable watch file name", () => {
    const name = buildSnapshotWatchFileName("https://chatgpt.com/c/abc")
    assert.equal(isSnapshotWatchFileName(name), true)
    assert.match(name, /^watch-v1-body-chatgpt-com-[0-9a-f]{8}\.md$/)
    assert.notEqual(name, buildSnapshotWatchFileName("https://chatgpt.com/c/abc", "other"))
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
    assert.match(markdown, /snapshotSpec: 1/)
    assert.match(markdown, /capture: body\n/)
    assert.match(markdown, /title: "Notes"/)
    assert.equal(snapshotWatchMarkdownBody(markdown), "hello")
  })

  it("resumes only a matching watch file of this version", () => {
    const url = "https://example.com/notes"
    const markdown = buildSnapshotWatchMarkdown({
      title: "Notes",
      url,
      savedAt: "2026-12-26T00:00:00.000Z",
      bodyText: "hello"
    })
    assert.equal(resumableSnapshotWatchBody(markdown, url, "body"), "hello")
    assert.equal(resumableSnapshotWatchBody(markdown, url, "other"), null)
    assert.equal(resumableSnapshotWatchBody(markdown, "https://example.com/x", "body"), null)
    const newer = markdown.replace("snapshotSpec: 1", "snapshotSpec: 2")
    assert.equal(resumableSnapshotWatchBody(newer, url, "body"), null)
  })

  it("keeps cache files under snapshots/cache and out of the merged name", () => {
    const name = buildSnapshotWatchCacheFileName("https://example.com/a", "2026-12-28T00:00:00.000Z")
    assert.equal(isSnapshotWatchCacheFileName(name), true)
    assert.equal(isCurrentSnapshotWatchCacheFileName(name, "https://example.com/a", "body"), true)
    assert.equal(isCurrentSnapshotWatchCacheFileName(name, "https://example.com/a", "other"), false)
    assert.equal(isSnapshotWatchCacheFileName("watchcache-abcd1234-20261228000000.md"), false)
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

describe("snapshot watch messages and registry", () => {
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

  it("rejects a scan over the byte limit", () => {
    assert.equal(
      isSnapshotWatchScanRequest({
        channel: "bmxt-snapshot-watch",
        op: "scan",
        url: "https://example.com/a",
        facts: { ...sampleFacts, fullText: "" },
        held: { id: "a".repeat(24), units: SNAPSHOT_WATCH_CAPTURE_MAX_BYTES + 1 }
      }),
      false
    )
  })

  it("knows only the declared capture values", () => {
    assert.equal(isSnapshotWatchCaptureMode("body"), true)
    assert.equal(isSnapshotWatchCaptureMode("viewport-stitch"), false)
    assert.equal(isSnapshotWatchCaptureMode("full-document"), false)
    assert.equal(isSnapshotWatchCaptureMode("body-diff"), false)
  })

  it("keeps an unknown capture paused and removable", () => {
    const entry = (url: string, capture: string) => ({
      url,
      fileName: buildSnapshotWatchFileName(url, capture),
      title: "Notes",
      capture,
      lastCacheFileName: "",
      lastFingerprint: "hello",
      updatedAt: "2026-12-28T00:00:00.000Z"
    })
    const active = entry("https://example.com/a", "body")
    const paused = entry("https://example.com/b", "future")
    const store = parseSnapshotWatchStore({ version: 1, entries: [active, paused] })
    assert.equal(store.entries.length, 2)
    assert.equal(store.entries[1]?.capture, "future")
    assert.equal(isSnapshotWatchEntryActive(store.entries[0]!), true)
    assert.equal(isSnapshotWatchEntryActive(store.entries[1]!), false)
    assert.deepEqual([...snapshotWatchFileNames(store)], [active.fileName])
    assert.equal(removeSnapshotWatchEntry(store, paused.url).entries.length, 1)
  })
})

describe("snapshot store limits and versions", () => {
  it("trims the oldest cache files by count and total bytes", () => {
    const files = ["a", "b", "c"].map((name) => ({
      fileName: name,
      capturedAt: name,
      markdown: "あ"
    }))
    assert.deepEqual(
      trimSnapshotWatchCacheFiles(files, 2, 100).map((file) => file.fileName),
      ["b", "c"]
    )
    assert.deepEqual(
      trimSnapshotWatchCacheFiles(files, 48, 6).map((file) => file.fileName),
      ["b", "c"]
    )
  })

  it("protects only the given watch files from eviction", () => {
    const entries = Array.from({ length: 502 }, (_, index) => ({
      id: String(index),
      fileName: index < 2 ? `watch-${index}.md` : `page-${index}.md`,
      title: "t",
      url: "https://example.com/",
      savedAt: new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString()
    }))
    const files = Object.fromEntries(entries.map((entry) => [entry.fileName, "x"]))
    const trimmed = trimInternalStoreToCap({ version: 1, entries, files }, new Set(["watch-0.md"]))
    assert.equal(trimmed.entries.length, 500)
    assert.equal(trimmed.files["watch-0.md"], "x")
    assert.equal(trimmed.files["watch-1.md"], undefined)
  })

  it("detects unknown store versions", () => {
    assert.equal(hasUnknownSnapshotStoreVersion({ version: 1, entries: [] }), false)
    assert.equal(hasUnknownSnapshotStoreVersion({ version: 2, entries: [] }), true)
    assert.equal(hasUnknownSnapshotStoreVersion(undefined), false)
    assert.equal(hasUnknownSnapshotIndexVersion('{"version":2,"entries":[]}'), true)
    assert.equal(hasUnknownSnapshotIndexVersion(null), false)
  })

  it("does not overwrite a newer spec file on reload", () => {
    const meta = {
      id: "snapshot:page.md",
      fileName: "page.md",
      title: "t",
      url: "https://example.com/",
      savedAt: "2026-12-28T00:00:00.000Z"
    }
    const newer = "---\nsnapshotSpec: 2\n---\nnew"
    const merged = mergeSnapshotStoreFromDocuments(
      { version: 1, entries: [meta], files: { "page.md": newer } },
      [{ meta, markdown: "---\nsnapshotSpec: 1\n---\nold" }]
    )
    assert.equal(merged.files["page.md"], newer)
  })
})

describe("snapshot watch cache stays out of listings", () => {
  const cacheName = "watchcache-v1-body-abcd1234-20261228000000.md"
  const mergedName = "watch-v1-body-example-com-abcd1234.md"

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
