import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { encodeLogLine } from "../../../../shared/lib/features/command-line/command-output.ts"
import { encodeLogStatusLine } from "../../../../shared/lib/features/command-line/log-status-marker.ts"
import { encodeTabRefInline } from "../../../../shared/lib/features/command-line/tab-ref-log.ts"
import { archiveLogLines, readLogArchive } from "../../../../shared/lib/features/prompt-log/log-archive.ts"
import {
  buildLogExportText,
  logExportFilename,
  toPlainLogLine
} from "../../../../shared/lib/features/prompt-log/plain-log.ts"

describe("setting -log-export (todo §49)", () => {
  it("turns in-band markers into plain text", () => {
    assert.equal(toPlainLogLine(encodeLogLine("error: x", "stderr")), "error: x")
    assert.equal(toPlainLogLine(encodeLogStatusLine("tabs", "ok")), "tabs OK")
    assert.equal(toPlainLogLine(encodeLogStatusLine("tabs", "ng")), "tabs NG")
    const chip = encodeTabRefInline({
      title: "Docs",
      faviconSrc: "https://example.com/f.ico",
      appearance: "chip",
      url: "https://example.com/"
    })
    const plain = encodeTabRefInline({ title: "Mail", faviconSrc: null, appearance: "plain" })
    assert.equal(toPlainLogLine(`> reload ${chip}`), "> reload Docs <https://example.com/>")
    assert.equal(toPlainLogLine(encodeLogStatusLine(`closed ${plain}`, "ok")), "closed Mail OK")
    assert.equal(toPlainLogLine("a\u001b[31mb\tc"), "a[31mb\tc")
  })

  it("masks invite and connection codes", () => {
    assert.equal(toPlainLogLine("> sync -pair bmxt-inv2.AbC_d-9"), "> sync -pair bmxt-inv2.***")
    assert.equal(toPlainLogLine("bmxt-rtc1.eyJhIjox"), "bmxt-rtc1.***")
    assert.equal(toPlainLogLine("!!!> sync -answer bmxt-rtc1.aaaa bbbb"), "!!!> sync -answer bmxt-rtc1.***")
    assert.equal(toPlainLogLine("(bmxt1.legacy) old"), "(bmxt1.***) old")
    assert.equal(toPlainLogLine("> [code bmxt-inv2.… 120]"), "> [code bmxt-inv2.… 120]")
  })

  it("masks secrets typed inline after password", () => {
    for (const kept of ["> password", "> password -unlock", "!!!> password -session 15", "> help password x"]) {
      assert.equal(toPlainLogLine(kept), kept)
    }
    assert.equal(toPlainLogLine("> password -unlock hunter2"), "> password -unlock ***")
    assert.equal(toPlainLogLine("> password hunter2;more"), "> password ***")
    assert.equal(
      toPlainLogLine("error: unknown password option: hunter2", ["unknown password option: "]),
      "error: unknown password option: ***"
    )
  })

  it("keeps every line in order, beyond the display cap", () => {
    const many = Array.from({ length: 6000 }, (_, i) => `line ${String(i)}`)
    archiveLogLines("a", many)
    archiveLogLines("a", [])
    archiveLogLines("a", ["> clear"])
    const single = buildLogExportText(readLogArchive(), (n) => `== ${String(n)}`)
    assert.equal(single.count, 6001)
    assert.ok(single.text.startsWith("line 0\n"))
    assert.ok(single.text.endsWith("> clear\n"))

    const mixed = buildLogExportText(
      [
        { sessionId: "a", lines: ["1"] },
        { sessionId: "b", lines: ["2"] },
        { sessionId: "a", lines: ["3"] }
      ],
      (n) => `== ${String(n)}`
    )
    assert.equal(mixed.text, "== 1\n1\n== 2\n2\n== 1\n3\n")
    assert.deepEqual(buildLogExportText([], String), { text: "", count: 0 })
  })

  it("names the file by local time", () => {
    assert.equal(logExportFilename(new Date(2026, 0, 2, 3, 4, 5)), "bmxt-prompt-log-20260102-030405.txt")
  })
})
