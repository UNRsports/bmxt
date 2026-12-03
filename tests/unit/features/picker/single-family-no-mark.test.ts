/**
 * EN: search / dom / setting pickers have no multi-mark model (todo §26.4).
 *     E2E for search/dom `| browse` waits on ListResult — contract is fixed here instead.
 * JA: search / dom / setting に複数 mark モデルは無い（todo §26.4）。
 *     search/dom の `| browse` e2e は ListResult 待ちのため、契約はここで固定する。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..")
const shared = join(root, "shared/lib/features")

function readFeatureSource(relUnderFeatures: string): string {
  return readFileSync(join(shared, relUnderFeatures), "utf8")
}

/** EN: Mark / multi-select tokens that must not appear in single-only picker sources. */
const MARK_FORBIDDEN = [
  "toggleMark",
  "onToggleMark",
  "markedTabIds",
  "markedKind",
  "--marked",
  "bmxt-tab-picker-row--marked",
  "selectRange"
] as const

describe("picker single-family no-mark contract", () => {
  it("search list picker body has highlight only (no mark model)", () => {
    const src = readFeatureSource("search/search-list-picker-body.tsx")
    for (const token of MARK_FORBIDDEN) {
      assert.equal(src.includes(token), false, `search picker must not contain ${token}`)
    }
    assert.ok(
      src.includes("bmxt-search-picker-row--hi") || src.includes("bmxt-tab-picker-row--hi"),
      "search picker should still have highlight chrome"
    )
  })

  it("dom list picker bodies have no mark model", () => {
    const normal = readFeatureSource("dom/dom-list-picker-body.tsx")
    const withBody = readFeatureSource("dom/dom-list-picker-body-with.tsx")
    for (const src of [normal, withBody]) {
      for (const token of MARK_FORBIDDEN) {
        assert.equal(src.includes(token), false, `dom picker must not contain ${token}`)
      }
    }
  })

  it("setting picker has no mark model", () => {
    const body = readFeatureSource("setting/setting-picker-body.tsx")
    const keyboard = readFeatureSource("setting/use-setting-picker-keyboard.ts")
    for (const src of [body, keyboard]) {
      for (const token of MARK_FORBIDDEN) {
        assert.equal(src.includes(token), false, `setting picker must not contain ${token}`)
      }
    }
  })

  it("tabs picker retains mark model (contrast)", () => {
    const plain = readFeatureSource("tabs/use-tab-picker-plain-extensions.ts")
    assert.ok(plain.includes("toggleCurrent"), "tabs must keep Tab mark via toggleCurrent")
    assert.ok(plain.includes("selectRange"), "tabs must keep Shift-range selectRange")
  })
})
