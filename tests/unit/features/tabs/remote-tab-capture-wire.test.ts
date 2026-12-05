/**
 * EN: Pack / quality / inventory helpers for `tab_capture` wire.
 * JA: `tab_capture` wire の分割・quality・inventory ヘルパ。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  packTabCaptureDataIntoChunks,
  tabCaptureFitsSingleResult
} from "../../../../shared/lib/features/tabs/remote-tab-capture-wire.ts"
import {
  clampTabShotQuality,
  formatTabShotTargetLine,
  parseTabShotInventoryBlob,
  serializeTabShotInventory
} from "../../../../shared/lib/features/tabs/dom-view-map.ts"

describe("remote-tab-capture-wire", () => {
  it("fits tiny payloads in a single result", () => {
    assert.equal(tabCaptureFitsSingleResult("image/jpeg", "abc", ""), true)
  })

  it("packs large base64 into ordered eof chunks with inventory on seq 0", () => {
    // EN: Soft cap is 180_000 bytes for the full JSON envelope — exceed it.
    const data = "A".repeat(200_000)
    const inventory = "tab-shot-target: i=1 path=0.1 kind=link href=/a label=Go box=1,2,3,4"
    assert.equal(tabCaptureFitsSingleResult("image/jpeg", data, inventory), false)
    const chunks = packTabCaptureDataIntoChunks("image/jpeg", data, inventory)
    assert.ok(chunks.length > 1)
    assert.equal(chunks[0]!.mime, "image/jpeg")
    assert.equal(chunks[0]!.inventory, inventory)
    assert.equal(chunks[1]!.inventory, "")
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

  it("round-trips tab-shot-target inventory lines", () => {
    const target = {
      index: 2,
      path: "0.3.1",
      kind: "button",
      label: "Submit",
      href: "",
      x: 10,
      y: 20,
      w: 80,
      h: 24
    }
    const line = formatTabShotTargetLine(target)
    assert.match(line, /^tab-shot-target:/)
    const blob = serializeTabShotInventory([target])
    const parsed = parseTabShotInventoryBlob(blob)
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0]!.index, 2)
    assert.equal(parsed[0]!.path, "0.3.1")
    assert.equal(parsed[0]!.kind, "button")
    assert.equal(parsed[0]!.label, "Submit")
    assert.equal(parsed[0]!.href, "")
    assert.equal(parsed[0]!.x, 10)
    assert.equal(parsed[0]!.y, 20)
    assert.equal(parsed[0]!.w, 80)
    assert.equal(parsed[0]!.h, 24)
  })
})
