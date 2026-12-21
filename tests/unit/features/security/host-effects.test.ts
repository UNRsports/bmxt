/**
 * EN: BMXt-gate host decoding (todo §38.H): the TS host reads Rust replies by shape only and drops
 *     anything it does not recognise, so malformed output never runs, stores or shows anything.
 * JA: BMXt-gate ホストの読み取り（todo §38.H）。Rust の応答は形だけを見て、知らないものは捨てる。
 *     不正な出力から実行 · 保存 · 表示は起きない。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  decodeEffects,
  decodeOpReply,
  decodeStepReply
} from "../../../../shared/lib/features/security/host/effects.ts"
import { decodeSecurityView } from "../../../../shared/lib/features/security/host/security-view.ts"
import { decodeHeldView } from "../../../../shared/lib/features/security/hold/held-view.ts"

describe("BMXt-gate host decoding", () => {
  it("keeps known effects and drops malformed or unknown ones", () => {
    const effects = decodeEffects([
      { kind: "run", command: { type: "ping" } },
      { kind: "run", command: "ping" },
      { kind: "reply", to: "dev-a", command: { type: "x" } },
      { kind: "notify", to: 1, command: {} },
      { kind: "store", slot: "audit", value: null },
      { kind: "store", slot: "vault", value: {} },
      { kind: "store", slot: "roster" },
      { kind: "timer", atMs: null },
      { kind: "timer", atMs: "soon" },
      { kind: "view", holds: [] },
      { kind: "exec", command: {} },
      null
    ])
    assert.deepEqual(
      effects.map((e) => e.kind),
      ["run", "reply", "store", "timer", "view"]
    )
    assert.deepEqual(decodeEffects("[]"), [])
  })

  it("treats an unreadable step reply as nothing to do", () => {
    assert.equal(decodeStepReply("{"), null)
    assert.equal(decodeStepReply('{"effects":[]}'), null)
    assert.deepEqual(decodeStepReply('{"state":"{}","effects":[{"kind":"need_snapshot"}],"accepted":"yes"}'), {
      state: "{}",
      effects: [{ kind: "need_snapshot" }],
      accepted: null
    })
    assert.deepEqual(decodeOpReply('{"ok":false,"effects":[{"kind":"store","slot":"audit","value":null}]}'), {
      ok: false,
      effects: [],
      body: {}
    })
  })

  it("reads a missing or malformed view as the safe empty state", () => {
    const empty = decodeSecurityView(null)
    assert.deepEqual(empty, {
      peerGrants: {},
      windowGrants: {},
      rosterVerified: false,
      roster: [],
      audit: { status: "locked" },
      grantAlert: null
    })
    const view = decodeSecurityView({
      peerGrants: { a: { dom: true, capture: false }, b: { dom: "yes" } },
      roster: { verified: true, members: [{ deviceId: "a", displayName: null, senderKind: "root" }] },
      audit: { status: "ok", records: [{ atMs: 1, from: "a", kind: "k", verdict: "sudo", approval: false }] },
      grantAlert: { scopes: ["peer", "vault"], detectedAtMs: 5 }
    })
    assert.deepEqual(view.peerGrants, { a: { dom: true, capture: false } })
    assert.deepEqual(view.roster, [{ deviceId: "a", displayName: null, senderKind: "unknown" }])
    assert.deepEqual(view.audit, { status: "ok", records: [] })
    assert.deepEqual(view.grantAlert, { scopes: ["peer"], detectedAtMs: 5 })
  })

  it("does not show a held request whose summary is malformed", () => {
    const base = {
      holdId: "h1",
      from: "dev-a",
      displayName: "desk\u202e",
      senderKind: "browser",
      offersWindowGrant: true,
      reason: null,
      summary: { requestType: "open_tabs", opKind: null, fields: [], hiddenFieldCount: 0 },
      confirmCode: "K7PF",
      createdAtMs: 1,
      expiresAtMs: 2
    }
    const view = decodeHeldView(base)
    assert.ok(view !== null)
    assert.equal(view.senderLabel, "desk (dev-a)")
    assert.equal(decodeHeldView({ ...base, summary: { requestType: "open_tabs", fields: [{ path: 1 }] } }), null)
    assert.equal(decodeHeldView({ ...base, offersWindowGrant: "yes" }), null)
    assert.equal(decodeHeldView({ ...base, confirmCode: undefined }), null)
  })
})
