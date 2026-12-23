/**
 * EN: §35 B2 — `sync -members` grant token (display only; `sync -allow` / `sync -deny` input is
 *     validated and applied by Rust, see `vault-flow.test.ts` and the `bmxt-gate` tests).
 * JA: §35 B2 — `sync -members` の許可表示（入力の検証と変更は Rust）。
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { peerGrantKindsToken } from "../../../../shared/lib/features/security/peer-grants/peer-grant-change.ts"

describe("peer grant change", () => {
  it("formats the members token", () => {
    assert.equal(peerGrantKindsToken(undefined), "")
    assert.equal(peerGrantKindsToken({ dom: true, capture: false }), "dom")
    assert.equal(peerGrantKindsToken({ dom: true, capture: true }), "dom,capture")
  })
})
