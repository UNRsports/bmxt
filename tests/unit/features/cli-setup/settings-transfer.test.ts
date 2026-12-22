import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { bytesToBase64Url } from "../../../../shared/lib/features/sync/crypto/bytes.ts"
import {
  parseSettingsTransferDocument,
  SettingsTransferAssembler
} from "../../../../shared/lib/features/cli-setup/settings-transfer.ts"

function chunk(seq: number, total: number, data: string, transferId = "t1") {
  return { transferId, seq, total, data }
}

describe("SettingsTransferAssembler", () => {
  it("reassembles in-order chunks", () => {
    const asm = new SettingsTransferAssembler()
    assert.deepEqual(asm.push(chunk(0, 3, "ab")), { kind: "partial" })
    assert.deepEqual(asm.push(chunk(1, 3, "cd")), { kind: "partial" })
    assert.deepEqual(asm.push(chunk(2, 3, "ef")), { kind: "complete", text: "abcdef" })
  })

  it("rejects gaps, mixed transfers and bad bounds", () => {
    const asm = new SettingsTransferAssembler()
    asm.push(chunk(0, 3, "a"))
    assert.deepEqual(asm.push(chunk(2, 3, "c")), { kind: "error", detail: "out_of_order" })
    asm.push(chunk(0, 2, "a"))
    assert.deepEqual(asm.push(chunk(1, 2, "b", "other")), { kind: "error", detail: "out_of_order" })
    assert.deepEqual(asm.push(chunk(1, 1, "x")), { kind: "error", detail: "invalid_chunk" })
    assert.deepEqual(asm.push(chunk(0, 0, "x")), { kind: "error", detail: "invalid_chunk" })
    assert.deepEqual(asm.push(chunk(0, 101, "x")), { kind: "error", detail: "invalid_chunk" })
    assert.deepEqual(asm.push(chunk(0, 1, "x".repeat(120_001))), { kind: "error", detail: "invalid_chunk" })
    assert.deepEqual(asm.push(chunk(0, 1, "日".repeat(40_001))), { kind: "error", detail: "invalid_chunk" })
  })

  it("restarts cleanly on a new seq 0", () => {
    const asm = new SettingsTransferAssembler()
    asm.push(chunk(0, 2, "stale"))
    assert.deepEqual(asm.push(chunk(0, 1, "fresh", "t2")), { kind: "complete", text: "fresh" })
  })
})

describe("parseSettingsTransferDocument", () => {
  const png = bytesToBase64Url(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))

  it("accepts a valid document with images", () => {
    const doc = parseSettingsTransferDocument(
      JSON.stringify({
        v: 1,
        settingsJson: "{\"version\":2}",
        files: [{ name: "background-image.png", dataB64: png }]
      })
    )
    assert.ok(doc)
    assert.equal(doc!.settingsJson, "{\"version\":2}")
    assert.deepEqual([...doc!.files.keys()], ["background-image.png"])
  })

  it("rejects unsafe names, bad versions and malformed data", () => {
    const base = { v: 1, settingsJson: "{}", files: [] as unknown[] }
    const bad = (overrides: Record<string, unknown>) =>
      parseSettingsTransferDocument(JSON.stringify({ ...base, ...overrides }))
    assert.equal(bad({ v: 2 }), null)
    assert.equal(bad({ settingsJson: 5 }), null)
    assert.equal(bad({ files: [{ name: "../x.png", dataB64: png }] }), null)
    assert.equal(bad({ files: [{ name: ".x.png", dataB64: png }] }), null)
    assert.equal(bad({ files: [{ name: "x.svg", dataB64: png }] }), null)
    assert.equal(bad({ files: [{ name: "x.png", dataB64: "!!" }] }), null)
    assert.equal(
      bad({
        files: [
          { name: "a.png", dataB64: png },
          { name: "b.png", dataB64: png },
          { name: "c.png", dataB64: png }
        ]
      }),
      null
    )
    assert.equal(parseSettingsTransferDocument("not json"), null)
  })
})
