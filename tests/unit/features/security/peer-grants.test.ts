/**
 * EN: §35 B1 — per-peer persistent dom / capture grants (default deny) and their effect on the
 *     receiver verdict.
 * JA: §35 B1 — 端末別の dom / capture 永続許可（既定拒否）と受信側判定への反映。
 */

import assert from "node:assert/strict"
import { before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { SECURITY_PEER_GRANTS_KEY } from "../../../../shared/lib/features/extension-storage/keys.ts"
import {
  isGrantableDeviceId,
  loadPeerGrants,
  normalizePeerGrants,
  updatePeerGrant
} from "../../../../shared/lib/features/security/peer-grants/peer-grants-store.ts"
import {
  securityEvaluate,
  type SecurityPolicyState
} from "../../../../shared/lib/features/security/policy/policy-glue.ts"

let local: Record<string, unknown> = {}

function installChromeStorage(): void {
  ;(globalThis as { chrome?: unknown }).chrome = {
    storage: {
      local: {
        get: async (key: string) => (key in local ? { [key]: local[key] } : {}),
        set: async (items: Record<string, unknown>) => {
          local = { ...local, ...structuredClone(items) }
        }
      }
    }
  }
}

describe("peer grants store", () => {
  beforeEach(() => {
    local = {}
    installChromeStorage()
  })

  it("defaults to no grants", async () => {
    assert.deepEqual(await loadPeerGrants(), {})
  })

  it("rejects malformed documents and device ids", () => {
    assert.deepEqual(normalizePeerGrants(null), {})
    assert.deepEqual(normalizePeerGrants({ version: 2, peers: { a: { dom: true } } }), {})
    assert.deepEqual(
      normalizePeerGrants({
        version: 1,
        peers: {
          good: { dom: true, capture: "yes" },
          "bad\u0000id": { dom: true },
          off: { dom: false, capture: false }
        }
      }),
      { good: { dom: true, capture: false } }
    )
    assert.equal(isGrantableDeviceId(""), false)
    assert.equal(isGrantableDeviceId("x".repeat(65)), false)
    assert.equal(isGrantableDeviceId("dev-1"), true)
  })

  it("allow / deny round-trip and removes empty grants", async () => {
    assert.deepEqual(await updatePeerGrant("dev-a", { dom: true }), { dom: true, capture: false })
    assert.deepEqual(await updatePeerGrant("dev-a", { capture: true }), { dom: true, capture: true })
    assert.deepEqual(await loadPeerGrants(), { "dev-a": { dom: true, capture: true } })
    await updatePeerGrant("dev-a", { dom: false, capture: false })
    assert.deepEqual(await loadPeerGrants(), {})
    const stored = local[SECURITY_PEER_GRANTS_KEY] as { version: number; peers: object }
    assert.equal(stored.version, 1)
    assert.deepEqual(stored.peers, {})
  })

  it("ignores invalid device ids", async () => {
    assert.deepEqual(await updatePeerGrant("", { dom: true }), { dom: false, capture: false })
    assert.equal(local[SECURITY_PEER_GRANTS_KEY], undefined)
  })
})

describe("peer grants in the receiver verdict (WASM)", () => {
  before(() => {
    ensureBmxtCoreForTests()
  })

  const base: SecurityPolicyState = { remoteNavAccept: true, peerGrants: [], windowGrants: [] }
  const domFrom = (from: string) => ({
    commandType: "dom_list",
    from,
    senderKind: "cli" as const,
    opKind: null
  })

  it("allows dom only for the granted peer and kind", () => {
    const state: SecurityPolicyState = {
      ...base,
      peerGrants: [{ deviceId: "dev-a", dom: true, capture: false }]
    }
    assert.deepEqual(securityEvaluate(domFrom("dev-a"), state, 1), { verdict: "allow" })
    assert.deepEqual(securityEvaluate(domFrom("dev-b"), state, 1), {
      verdict: "deny",
      detail: "peer_grant_denied:dom"
    })
    assert.deepEqual(
      securityEvaluate({ ...domFrom("dev-a"), commandType: "tab_capture" }, state, 1),
      { verdict: "deny", detail: "peer_grant_denied:capture" }
    )
  })

  it("a dom grant never lets mutations through", () => {
    const state: SecurityPolicyState = {
      ...base,
      peerGrants: [{ deviceId: "dev-a", dom: true, capture: true }]
    }
    assert.deepEqual(
      securityEvaluate({ ...domFrom("dev-a"), commandType: "tabs_ops", opKind: "close_tabs" }, state, 1),
      { verdict: "hold" }
    )
  })
})
