/**
 * EN: §35 B1 — per-peer persistent dom / capture grants (default deny) and their effect on the
 *     receiver verdict.
 * JA: §35 B1 — 端末別の dom / capture 永続許可（既定拒否）と受信側判定への反映。
 */

import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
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
import type { SecurityVerdict } from "../../../../shared/lib/features/security/policy/policy-glue.ts"
import { createVault } from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

/** EN: Compare the verdict fields only; `audit` is asserted separately (todo §38.C). */
function verdictOnly(v: SecurityVerdict): Omit<SecurityVerdict, "audit"> {
  if (v.verdict === "deny") {
    return { verdict: v.verdict, detail: v.detail }
  }
  return { verdict: v.verdict }
}

const fake = createFakeChromeStorage()
const PASSWORD = "correct horse battery"

describe("peer grants store", () => {
  before(async () => {
    await ensureBmxtCoreForTests()
    fake.install()
  })

  after(() => {
    fake.restore()
  })

  beforeEach(async () => {
    fake.clear()
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
  })

  it("defaults to no grants", async () => {
    assert.deepEqual(await loadPeerGrants(), {})
  })

  it("rejects malformed documents and device ids", () => {
    assert.deepEqual(normalizePeerGrants(null), {})
    assert.deepEqual(normalizePeerGrants({ version: 1, peers: { a: { dom: true } } }), {})
    assert.deepEqual(
      normalizePeerGrants({
        version: 2,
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
    const stored = fake.local.get(SECURITY_PEER_GRANTS_KEY) as { version: number; peers: object; mac: string }
    assert.equal(stored.version, 2)
    assert.deepEqual(stored.peers, {})
    assert.equal(typeof stored.mac, "string")
  })

  it("ignores invalid device ids", async () => {
    assert.deepEqual(await updatePeerGrant("", { dom: true }), { dom: false, capture: false })
    assert.equal(fake.local.get(SECURITY_PEER_GRANTS_KEY), undefined)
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
    assert.deepEqual(verdictOnly(securityEvaluate(domFrom("dev-a"), state, 1)), { verdict: "allow" })
    assert.deepEqual(verdictOnly(securityEvaluate(domFrom("dev-b"), state, 1)), {
      verdict: "deny",
      detail: "peer_grant_denied:dom"
    })
    assert.deepEqual(
      verdictOnly(securityEvaluate({ ...domFrom("dev-a"), commandType: "tab_capture" }, state, 1)),
      { verdict: "deny", detail: "peer_grant_denied:capture" }
    )
  })

  it("a dom grant never lets mutations through", () => {
    const state: SecurityPolicyState = {
      ...base,
      peerGrants: [{ deviceId: "dev-a", dom: true, capture: true }]
    }
    assert.deepEqual(
      verdictOnly(securityEvaluate({ ...domFrom("dev-a"), commandType: "tabs_ops", opKind: "close_tabs" }, state, 1)),
      { verdict: "hold" }
    )
  })
})
