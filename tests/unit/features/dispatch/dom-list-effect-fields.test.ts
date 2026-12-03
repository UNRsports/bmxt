/**
 * EN: DomList HostEffect field plumbing (no live RTC / Chrome tabs).
 * JA: DomList HostEffect のフィールド配線（ライブ RTC / Chrome タブなし）。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { HostEffect } from "../../../../shared/lib/features/dispatch/effect-types.ts"

function asDomList(e: HostEffect): Extract<HostEffect, { kind: "dom_list" }> {
  if (e.kind !== "dom_list") {
    throw new Error(`expected dom_list, got ${e.kind}`)
  }
  return e
}

describe("dom_list HostEffect fields", () => {
  it("accepts peer + scroll-scan shape from codegen", () => {
    const effect = asDomList({
      kind: "dom_list",
      flavor: "--html",
      pattern: "",
      pickerMode: "normal",
      showTag: "false",
      device_id: "peer1",
      tab_id: 42,
      scope: "viewport",
      scroll_scan: "true",
      scroll_step_vh: 80,
      scroll_max: 4,
      scroll_stable: 2
    })
    assert.equal(effect.device_id, "peer1")
    assert.equal(effect.tab_id, 42)
    assert.equal(effect.scope, "viewport")
    assert.equal(effect.scroll_scan, "true")
    assert.equal(effect.scroll_step_vh, 80)
  })

  it("local default shape uses empty device and tab_id -1", () => {
    const effect = asDomList({
      kind: "dom_list",
      flavor: "--html",
      pattern: "",
      pickerMode: "normal",
      showTag: "false",
      device_id: "",
      tab_id: -1,
      scope: "document",
      scroll_scan: "false",
      scroll_step_vh: 100,
      scroll_max: 8,
      scroll_stable: 2
    })
    assert.equal(effect.device_id.trim(), "")
    assert.equal(effect.tab_id, -1)
    assert.equal(effect.scroll_scan, "false")
  })
})
