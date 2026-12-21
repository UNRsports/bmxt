import { before, describe, it } from "node:test"
import assert from "node:assert/strict"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  parseSettingsExportJson,
  settingsImportImageFiles
} from "../../../../shared/lib/features/setting/settings-export.ts"

before(() => {
  ensureBmxtCoreForTests()
})

function bundle(appearance: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ version: 2, locale: "en", appearance, ...extra })
}

describe("settings import (Rust settings_import)", () => {
  it("keeps the former refusal messages", async () => {
    await assert.rejects(parseSettingsExportJson("{", new Map()), /invalid settings\.json/)
    await assert.rejects(
      parseSettingsExportJson(JSON.stringify({ version: 9 }), new Map()),
      /unsupported settings version/
    )
    await assert.rejects(
      parseSettingsExportJson(JSON.stringify({ version: 2, locale: "en" }), new Map()),
      /invalid appearance/
    )
  })

  it("drops invalid values instead of storing them", async () => {
    const settings = await parseSettingsExportJson(
      bundle(
        { fg: "url(javascript:x)", fontFamily: "a;}body{", fontSize: "12", syncLinkFg: "#ABC" },
        { syncHoldIntervalMs: 1e12, searchLegendMode: "<b>" }
      ),
      new Map()
    )
    assert.equal(settings.appearance.fg, null)
    assert.equal(settings.appearance.fontFamily, null)
    assert.equal(settings.appearance.fontSize, "12px")
    assert.equal(settings.appearance.syncLinkFg, "#aabbcc")
    assert.equal(settings.syncHoldIntervalMs, 300_000)
    assert.equal(settings.searchLegendMode, "text")
  })

  it("reads only bundle-local image files with an allowed extension", async () => {
    const files = new Map<string, Uint8Array>([
      ["background-image.png", new Uint8Array([1, 2, 3])],
      ["x.gif", new Uint8Array([1])]
    ])
    const text = bundle({
      bgImageFile: "background-image.png",
      editPicker: true,
      picker: { bgImageFile: "../background-image.png" }
    })
    const settings = await parseSettingsExportJson(text, files)
    assert.equal(settings.appearance.bgImageDataUrl, "data:image/png;base64,AQID")
    assert.equal(settings.appearance.picker.bgImageDataUrl, null)
    assert.deepEqual(await settingsImportImageFiles(text), {
      background: "background-image.png",
      picker: null
    })
    assert.deepEqual(await settingsImportImageFiles(bundle({ bgImageFile: "x.gif" })), {
      background: null,
      picker: null
    })
  })
})
