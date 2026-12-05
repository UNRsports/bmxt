/**
 * EN: Pack / quality helpers for `tab_capture` wire.
 * JA: `tab_capture` wire の分割・quality ヘルパ。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  packTabCaptureDataIntoChunks,
  tabCaptureFitsSingleResult
} from "../../../../shared/lib/features/tabs/remote-tab-capture-wire.ts"
import { clampTabShotQuality } from "../../../../shared/lib/features/tabs/capture-visible-tab.ts"

describe("remote-tab-capture-wire", () => {
  it("fits tiny payloads in a single result", () => {
    assert.equal(tabCaptureFitsSingleResult("image/jpeg", "abc"), true)
  })

  it("packs large base64 into ordered eof chunks", () => {
    // EN: Soft cap is 180_000 bytes for the full JSON envelope — exceed it.
    const data = "A".repeat(200_000)
    assert.equal(tabCaptureFitsSingleResult("image/jpeg", data), false)
    const chunks = packTabCaptureDataIntoChunks("image/jpeg", data)
    assert.ok(chunks.length > 1)
    assert.equal(chunks[0]!.mime, "image/jpeg")
    assert.equal(chunks[chunks.length - 1]!.eof, true)
    assert.equal(chunks.map((c) => c.data).join(""), data)
    for (let i = 0; i < chunks.length; i += 1) {
      assert.equal(chunks[i]!.seq, i)
    }
  })

  it("clamps quality to 0..=100", () => {
    assert.equal(clampTabShotQuality(60), 60)
    assert.equal(clampTabShotQuality(-1), 0)
    assert.equal(clampTabShotQuality(140), 100)
    assert.equal(clampTabShotQuality(Number.NaN), 60)
  })
})
