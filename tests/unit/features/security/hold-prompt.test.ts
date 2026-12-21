/**
 * EN: Approval picker prompt (todo §38.L) through the product WASM. The dialogue and its messages
 *     are Rust (`bmxt_gate::hold_prompt`, unit tests there); these tests check the host side:
 *     the context it builds, that replies decode, and that malformed replies carry no action.
 * JA: 承認 picker のプロンプト（todo §38.L）を製品 WASM で検証する。対話と文言は Rust（単体テストはそちら）。
 *     ここではホスト側（組み立てる入力 · 返答の解釈 · 不正な返答から操作が出ないこと）を確かめる。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmSecurityHoldPromptStep } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import type { HeldRequestView } from "../../../../shared/lib/features/security/hold/held-view.ts"
import {
  decodeHoldPromptReply,
  holdPromptContextJson,
  holdPromptEventJson,
  type HoldPromptEvent,
  type HoldPromptReply
} from "../../../../shared/lib/features/security/hold-picker/hold-prompt.ts"

const NOW = 1_700_000_000_000
const root = join(import.meta.dirname, "..", "..", "..", "..")

function held(grant: boolean): HeldRequestView {
  return {
    holdId: "h1",
    from: "peer-a",
    senderLabel: "Laptop",
    senderKind: grant ? "browser" : "cli",
    offersWindowGrant: grant,
    reason: null,
    summary: { requestType: "open_tabs", opKind: null, fields: [], hiddenFieldCount: 0 },
    confirmCode: "K7PF",
    createdAtMs: NOW - 5_000,
    expiresAtMs: NOW + 60_000
  }
}

function step(state: string, event: HoldPromptEvent, grant: boolean, approval: number | null): HoldPromptReply {
  const context = holdPromptContextJson([held(grant)], "h1", approval)
  const reply = decodeHoldPromptReply(wasmSecurityHoldPromptStep(state, holdPromptEventJson(event), context, NOW))
  assert.ok(reply !== null)
  return reply
}

describe("approval picker prompt (todo §38.L)", () => {
  before(() => {
    ensureBmxtCoreForTests()
  })

  it("approves only after the confirmation code, with the chosen grant", () => {
    const first = step("", { kind: "line", text: "approve" }, true, NOW + 60_000)
    assert.equal(first.action, null)
    assert.equal(first.ask, "security.holdPrompt.ask.code")
    const code = step(first.state, { kind: "line", text: "k7pf" }, true, NOW + 60_000)
    assert.equal(code.action, null)
    assert.equal(code.ask, "security.holdPrompt.ask.grant")
    const done = step(code.state, { kind: "line", text: "2" }, true, NOW + 60_000)
    assert.deepEqual(done.action, { kind: "approve", holdId: "h1", confirm: "K7PF", grant: "min15" })
    const result = step(done.state, { kind: "result", action: "approve", accepted: true }, true, null)
    assert.deepEqual(
      result.lines.map((line) => line.key),
      ["security.holdPrompt.approved"]
    )
  })

  it("never approves without an approval session or after a wrong code", () => {
    const closed = step("", { kind: "line", text: "approve" }, false, null)
    assert.equal(closed.action, null)
    assert.deepEqual(
      closed.lines.map((line) => line.key),
      ["security.holdPrompt.sessionNeeded"]
    )
    const asked = step("", { kind: "line", text: "approve" }, false, NOW + 60_000)
    const wrong = step(asked.state, { kind: "line", text: "AAAA" }, false, NOW + 60_000)
    assert.equal(wrong.action, null)
    assert.deepEqual(wrong.lines[0], { key: "security.holdPrompt.codeWrong", params: { left: "2" } })
  })

  it("denies without a code", () => {
    const reply = step("", { kind: "line", text: "deny" }, false, null)
    assert.deepEqual(reply.action, { kind: "deny", holdId: "h1" })
  })

  it("fails closed on malformed input and replies", () => {
    const context = holdPromptContextJson([held(false)], "h1", NOW + 60_000)
    assert.equal(
      decodeHoldPromptReply(wasmSecurityHoldPromptStep("{bad", holdPromptEventJson({ kind: "cancel" }), context, NOW)),
      null
    )
    assert.equal(
      decodeHoldPromptReply(wasmSecurityHoldPromptStep("", '{"kind":"approve_now"}', context, NOW)),
      null
    )
    const forged = JSON.stringify({
      ok: true,
      state: "{}",
      turn: { lines: [], ask: "x", action: { kind: "approve", holdId: "h1", confirm: "K7PF", grant: "forever" } }
    })
    assert.equal(decodeHoldPromptReply(forged), null)
    assert.equal(decodeHoldPromptReply('{"ok":false}'), null)
  })

  it("defines every prompt key in both locales", () => {
    const rust = readFileSync(join(root, "shared/crates/bmxt-gate/src/hold_prompt.rs"), "utf8")
    const messages = JSON.parse(
      readFileSync(join(root, "shared/lib/features/setting/i18n/namespaces/security.json"), "utf8")
    ) as Record<string, { en?: string; ja?: string }>
    const keys = new Set(rust.match(/security\.holdPrompt\.[A-Za-z.]+/g) ?? [])
    assert.ok(keys.size > 10)
    for (const key of keys) {
      assert.equal(typeof messages[key]?.en, "string", key)
      assert.equal(typeof messages[key]?.ja, "string", key)
    }
  })
})
