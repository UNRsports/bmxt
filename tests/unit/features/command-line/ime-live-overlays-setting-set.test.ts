import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { resolveSettingSetImeOverlay } from "../../../../shared/lib/features/setting/setting-set-ime-overlay.ts"
import { SETTING_SET_KEY_TOKENS } from "../../../../shared/lib/features/setting/setting-set-args.ts"

describe("setting -set IME live overlay", () => {
  it("offers closed keys after setting -set ", () => {
    const line = "setting -set "
    const model = resolveSettingSetImeOverlay(line, line.length)
    assert.ok(model)
    assert.equal(model?.tier, "third")
    assert.deepEqual(model?.candidates, [...SETTING_SET_KEY_TOKENS])
  })

  it("prefix-filters key candidates while typing", () => {
    const line = "setting -set pro"
    const model = resolveSettingSetImeOverlay(line, line.length)
    assert.deepEqual(model?.candidates, ["prompt-fire"])
  })

  it("substring-filters keys by a single letter with prefix hits first", () => {
    const line = "setting -set f"
    const model = resolveSettingSetImeOverlay(line, line.length)
    const cands = model?.candidates ?? []
    assert.deepEqual(cands.slice(0, 2), ["fg", "font"])
    assert.ok(cands.includes("prompt-fire"), `expected prompt-fire in ${cands.join(",")}`)
  })

  it("offers discrete values after setting -set locale ", () => {
    const line = "setting -set locale "
    const model = resolveSettingSetImeOverlay(line, line.length)
    assert.deepEqual(model?.candidates, ["ja", "en"])
  })

  it("offers on/off after setting -set prompt-fire ", () => {
    const line = "setting -set prompt-fire "
    const model = resolveSettingSetImeOverlay(line, line.length)
    assert.deepEqual(model?.candidates, ["on", "off"])
  })

  it("offers clear tokens for free-form appearance keys", () => {
    const line = "setting -set fg "
    const model = resolveSettingSetImeOverlay(line, line.length)
    assert.deepEqual(model?.candidates, ["default", "reset"])
  })

  it("ignores unrelated commands", () => {
    const line = "tab -set "
    const model = resolveSettingSetImeOverlay(line, line.length)
    assert.equal(model, null)
  })
})
