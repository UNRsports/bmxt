import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  fingerprintDomCaptureLines,
  formatDomScrollScanMetaLine,
  sanitizeDomScrollScanOptions
} from "../../../../shared/lib/features/dom/dom-scroll-scan.ts"

describe("dom-scroll-scan", () => {
  it("fingerprints body after blank header line", () => {
    const a = fingerprintDomCaptureLines([
      "dom -list --normal (--html)",
      "Title",
      "https://example.com/",
      "",
      "├ <div>",
      "│ ├ <a>"
    ])
    const b = fingerprintDomCaptureLines([
      "dom -list --normal (--html)",
      "Other title",
      "https://example.com/x",
      "",
      "├ <div>",
      "│ ├ <a>"
    ])
    const c = fingerprintDomCaptureLines([
      "dom -list --normal (--html)",
      "Title",
      "https://example.com/",
      "",
      "├ <div>",
      "│ ├ <a>",
      "│ ├ <span>"
    ])
    assert.equal(a, b)
    assert.notEqual(a, c)
  })

  it("sanitizes scroll-scan bounds", () => {
    const o = sanitizeDomScrollScanOptions({
      enabled: true,
      stepVh: 999,
      maxSteps: 0,
      stableNeed: 99
    })
    assert.equal(o.enabled, true)
    assert.equal(o.stepVh, 200)
    assert.equal(o.maxSteps, 1)
    assert.equal(o.stableNeed, 5)
  })

  it("formats meta line for stdout", () => {
    const line = formatDomScrollScanMetaLine({
      steps: 3,
      stableStreak: 2,
      reason: "stable_diff",
      stepVh: 100,
      maxSteps: 8,
      stableNeed: 2
    })
    assert.match(line, /scroll-scan:/)
    assert.match(line, /reason=stable_diff/)
    assert.match(line, /steps=3/)
  })
})
