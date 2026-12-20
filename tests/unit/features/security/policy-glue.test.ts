/**
 * EN: TS ↔ Rust (`bmxt-security` WASM) boundary for the receiver policy.
 * JA: 受信側ポリシーの TS ↔ Rust（WASM）境界。
 */

import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  securityEvaluate,
  securityGrantExpiry,
  securityHoldAdmit,
  securityHoldExpire,
  securityHoldTake,
  securityNormalizeReason,
  securityOffersWindowGrant,
  type SecurityPolicyState
} from "../../../../shared/lib/features/security/policy/policy-glue.ts"
import type { SecurityVerdict } from "../../../../shared/lib/features/security/policy/policy-glue.ts"
import {
  SECURITY_HOLD_MAX_PER_SENDER,
  SECURITY_HOLD_TTL_MS
} from "../../../../shared/lib/features/sync/wire/wire.gen.ts"

/** EN: Compare the verdict fields only; `audit` is asserted separately (todo §38.C). */
function verdictOnly(v: SecurityVerdict): Omit<SecurityVerdict, "audit"> {
  if (v.verdict === "deny") {
    return { verdict: v.verdict, detail: v.detail }
  }
  return { verdict: v.verdict }
}

const EMPTY: SecurityPolicyState = { remoteNavAccept: true, peerGrants: [], windowGrants: [] }

describe("security policy glue (WASM)", () => {
  before(() => {
    ensureBmxtCoreForTests()
  })

  it("allows reads, holds mutations, denies dom/capture without grants", () => {
    const meta = { from: "peer-a", senderKind: "cli" as const, opKind: null }
    assert.equal(securityEvaluate({ ...meta, commandType: "tabs_list" }, EMPTY, 1).audit, false)
    assert.equal(securityEvaluate({ ...meta, commandType: "open_tabs" }, EMPTY, 1).audit, true)
    assert.equal(securityEvaluate({ ...meta, commandType: "dom_list" }, EMPTY, 1).audit, true)
    assert.deepEqual(verdictOnly(securityEvaluate({ ...meta, commandType: "tabs_list" }, EMPTY, 1)), {
      verdict: "allow"
    })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...meta, commandType: "open_tabs" }, EMPTY, 1)), {
      verdict: "hold"
    })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...meta, commandType: "dom_list" }, EMPTY, 1)), {
      verdict: "deny",
      detail: "peer_grant_denied:dom"
    })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...meta, commandType: "tab_capture" }, EMPTY, 1)), {
      verdict: "deny",
      detail: "peer_grant_denied:capture"
    })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...meta, commandType: "made_up" }, EMPTY, 1)), {
      verdict: "deny",
      detail: "security_unknown_request"
    })
  })

  it("remote-nav off denies before hold; passive nav ops pass", () => {
    const off: SecurityPolicyState = { ...EMPTY, remoteNavAccept: false }
    const click = { commandType: "nav_control", from: "p", senderKind: "cli" as const, opKind: "click" }
    assert.deepEqual(verdictOnly(securityEvaluate(click, off, 1)), {
      verdict: "deny",
      detail: "remote_nav_disabled"
    })
    assert.deepEqual(verdictOnly(securityEvaluate(click, EMPTY, 1)), { verdict: "hold" })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...click, opKind: "heartbeat" }, EMPTY, 1)), {
      verdict: "allow"
    })
  })

  it("window grants apply to browser senders only and expire", () => {
    const state: SecurityPolicyState = {
      ...EMPTY,
      windowGrants: [{ deviceId: "p", expiresAtMs: 100 }]
    }
    const browser = { commandType: "tabs_ops", from: "p", senderKind: "browser" as const, opKind: "reload" }
    assert.deepEqual(verdictOnly(securityEvaluate(browser, state, 50)), { verdict: "allow" })
    assert.deepEqual(verdictOnly(securityEvaluate(browser, state, 100)), { verdict: "hold" })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...browser, senderKind: "cli" }, state, 50)), {
      verdict: "hold"
    })
    assert.deepEqual(verdictOnly(securityEvaluate({ ...browser, from: "other" }, state, 50)), { verdict: "hold" })
  })

  it("rejects non-finite clocks (fail-closed)", () => {
    const meta = { commandType: "ping", from: "p", senderKind: "browser" as const, opKind: null }
    assert.equal(securityEvaluate(meta, EMPTY, Number.NaN).verdict, "deny")
    assert.equal(securityEvaluate(meta, EMPTY, -5).verdict, "deny")
  })

  it("hold queue: admit, duplicate, per-sender cap, take, ttl", () => {
    let queue = { entries: [] as { holdId: string; requestId: string; from: string; requestType: string; createdAtMs: number; expiresAtMs: number }[] }
    for (let i = 0; i < SECURITY_HOLD_MAX_PER_SENDER; i += 1) {
      const r = securityHoldAdmit(
        queue,
        { holdId: `h${String(i)}`, requestId: `r${String(i)}`, from: "a", requestType: "open_tabs" },
        0
      )
      assert.ok(r)
      assert.equal(r.outcome, "admitted")
      queue = r.queue
    }
    const dup = securityHoldAdmit(queue, { holdId: "hx", requestId: "r0", from: "a", requestType: "open_tabs" }, 0)
    assert.equal(dup?.outcome, "duplicate")
    const full = securityHoldAdmit(queue, { holdId: "hy", requestId: "ry", from: "a", requestType: "open_tabs" }, 0)
    assert.equal(full?.outcome, "sender_full")

    const taken = securityHoldTake(queue, "h0", 1)
    assert.equal(taken?.entry?.requestId, "r0")
    assert.equal(taken?.queue.entries.length, SECURITY_HOLD_MAX_PER_SENDER - 1)

    const late = securityHoldTake(queue, "h1", SECURITY_HOLD_TTL_MS)
    assert.equal(late?.entry, null)

    const expired = securityHoldExpire(queue, SECURITY_HOLD_TTL_MS)
    assert.equal(expired?.expired.length, SECURITY_HOLD_MAX_PER_SENDER)
    assert.equal(expired?.queue.entries.length, 0)
  })

  it("normalizes reasons with the Rust rules", () => {
    assert.deepEqual(securityNormalizeReason(undefined), { ok: true, reason: null })
    assert.deepEqual(securityNormalizeReason("  open docs "), { ok: true, reason: "open docs" })
    assert.deepEqual(securityNormalizeReason("a\nb"), { ok: false })
    assert.deepEqual(securityNormalizeReason("x".repeat(301)), { ok: false })
    assert.deepEqual(securityNormalizeReason(42), { ok: false })
  })

  it("computes grant expiry and window-grant offer", () => {
    assert.deepEqual(securityGrantExpiry("min15", 1000), { expiresAtMs: 1000 + 15 * 60 * 1000 })
    assert.deepEqual(securityGrantExpiry("browser_session", 1000), { expiresAtMs: null })
    assert.equal(securityOffersWindowGrant("browser"), true)
    assert.equal(securityOffersWindowGrant("cli"), false)
    assert.equal(securityOffersWindowGrant("unknown"), false)
  })
})
