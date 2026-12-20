/**
 * EN: §35 B2 — `sync -allow` / `sync -deny` change mapping (closed vocabulary from Rust).
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  parsePeerGrantAction,
  parsePeerGrantKinds,
  peerGrantChangeFor,
  peerGrantKindsToken
} from "../../../../shared/lib/features/security/peer-grants/peer-grant-change.ts"

describe("peer grant change", () => {
  it("accepts only the closed vocabulary", () => {
    assert.equal(parsePeerGrantAction("allow"), "allow")
    assert.equal(parsePeerGrantAction("deny"), "deny")
    assert.equal(parsePeerGrantAction("ALLOW"), null)
    assert.equal(parsePeerGrantKinds("all"), "all")
    assert.equal(parsePeerGrantKinds("write"), null)
  })

  it("changes only the named kinds", () => {
    assert.deepEqual(peerGrantChangeFor("allow", "dom"), { dom: true })
    assert.deepEqual(peerGrantChangeFor("deny", "capture"), { capture: false })
    assert.deepEqual(peerGrantChangeFor("deny", "all"), { dom: false, capture: false })
  })

  it("formats the members token", () => {
    assert.equal(peerGrantKindsToken(undefined), "")
    assert.equal(peerGrantKindsToken({ dom: true, capture: false }), "dom")
    assert.equal(peerGrantKindsToken({ dom: true, capture: true }), "dom,capture")
  })
})
