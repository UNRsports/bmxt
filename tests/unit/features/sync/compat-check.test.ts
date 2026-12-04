/**
 * EN: Intentional NG / OK cases for CLI↔extension compat evaluation (§29).
 * JA: CLI↔拡張互換評価の意図的 NG / OK ケース（§29）。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  BMXT_COMPAT_FEATURES,
  BMXT_WIRE_PROTOCOL
} from "../../../../shared/lib/features/sync/compat/constants.ts"
import {
  advertFromOptionalFields,
  evaluateCompat,
  localCompatAdvert,
  normalizePeerFeatures
} from "../../../../shared/lib/features/sync/compat/evaluate-compat.ts"

describe("compat evaluateCompat (§29)", () => {
  it("ok when advert matches local wire + features", () => {
    const peer = localCompatAdvert("0.96.1")
    const verdict = evaluateCompat(peer)
    assert.equal(verdict.ok, true)
    assert.equal(verdict.continueConnection, true)
    assert.equal(verdict.wireMismatch, false)
    assert.equal(verdict.legacyPeer, false)
    assert.deepEqual(verdict.missingFeatures, [])
  })

  it("wire mismatch warns but continues", () => {
    const peer = advertFromOptionalFields({
      wireProtocol: 999,
      productVersion: "x",
      features: [...BMXT_COMPAT_FEATURES]
    })
    const verdict = evaluateCompat(peer)
    assert.equal(verdict.ok, false)
    assert.equal(verdict.wireMismatch, true)
    assert.equal(verdict.continueConnection, true)
    assert.equal(verdict.peerWireProtocol, 999)
  })

  it("missing feature is listed and continues", () => {
    const features = BMXT_COMPAT_FEATURES.filter((f) => f !== "dom_list")
    const peer = advertFromOptionalFields({
      wireProtocol: BMXT_WIRE_PROTOCOL,
      productVersion: "x",
      features
    })
    const verdict = evaluateCompat(peer)
    assert.equal(verdict.ok, false)
    assert.deepEqual(verdict.missingFeatures, ["dom_list"])
    assert.equal(verdict.continueConnection, true)
  })

  it("legacy peer (no fields) soft-warns and continues", () => {
    const peer = advertFromOptionalFields({})
    const verdict = evaluateCompat(peer)
    assert.equal(verdict.ok, false)
    assert.equal(verdict.legacyPeer, true)
    assert.equal(verdict.continueConnection, true)
    assert.equal(verdict.wireMismatch, false)
  })

  it("unknown feature tokens are ignored (not warned)", () => {
    const normalized = normalizePeerFeatures([
      "dom_list",
      "future_token_xyz",
      "dom_list"
    ])
    assert.deepEqual(normalized, ["dom_list"])
    const peer = advertFromOptionalFields({
      wireProtocol: BMXT_WIRE_PROTOCOL,
      productVersion: "x",
      features: [...BMXT_COMPAT_FEATURES, "future_token_xyz"]
    })
    const verdict = evaluateCompat(peer)
    assert.equal(verdict.ok, true)
    assert.equal(verdict.continueConnection, true)
  })
})
