import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  holdCapture,
  readHeldCaptureChunk,
  releaseHeldCapture
} from "../../../../shared/lib/features/snapshot/snapshot-capture-hold.ts"
import type { SnapshotWatchPageFacts } from "../../../../shared/lib/features/snapshot/snapshot-watch-in-page.ts"
import {
  SNAPSHOT_CAPTURE_CHUNK_UNITS,
  isSnapshotCaptureEnvelope
} from "../../../../shared/lib/features/snapshot/snapshot-watch-message.ts"

function facts(fullText: string): SnapshotWatchPageFacts {
  return {
    probeOk: true,
    fullText,
    fullTextBytes: fullText.length,
    scrollHeight: 1,
    clientHeight: 1,
    title: "t",
    url: "https://example.com/",
    scrollTop: 0
  }
}

describe("chunked snapshot capture", () => {
  it("sends short text inline", () => {
    const envelope = holdCapture(facts("hello"))
    assert.equal(envelope.held, undefined)
    assert.equal(envelope.facts.fullText, "hello")
  })

  it("holds long text and returns it in chunks without splitting pairs", () => {
    const text = `${"a".repeat(SNAPSHOT_CAPTURE_CHUNK_UNITS - 1)}😀${"b".repeat(10)}`
    const envelope = holdCapture(facts(text))
    assert.equal(isSnapshotCaptureEnvelope(envelope), true)
    const held = envelope.held!
    let out = ""
    while (out.length < held.units) {
      const chunk = readHeldCaptureChunk(held.id, out.length)!
      assert.ok(chunk.length <= SNAPSHOT_CAPTURE_CHUNK_UNITS)
      assert.ok(chunk.isWellFormed())
      out += chunk
    }
    assert.equal(out, text)
    releaseHeldCapture(held.id)
    assert.equal(readHeldCaptureChunk(held.id, 0), null)
  })
})
