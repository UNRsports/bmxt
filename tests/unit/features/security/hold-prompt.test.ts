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
import {
  wasmSecurityHoldPromptCandidates,
  wasmSecurityHoldPromptStep
} from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import type { HeldRequestView } from "../../../../shared/lib/features/security/hold/held-view.ts"
import {
  decodeHoldPromptCandidates,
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
    expiresAtMs: NOW + 60_000,
    paused: false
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

  it("opens a closed approval session inside the picker before asking for the code", () => {
    const closed = step("", { kind: "line", text: "approve" }, false, null)
    assert.equal(closed.action, null)
    assert.deepEqual(
      closed.lines.map((line) => line.key),
      ["security.holdPrompt.sessionIntro"]
    )
    assert.equal(closed.ask, "security.holdPrompt.ask.minutes")
    assert.equal(closed.engage, "h1")
    assert.equal(closed.secret, false)
    const password = step(closed.state, { kind: "line", text: "15" }, false, null)
    assert.equal(password.secret, true)
    assert.equal(password.ask, "security.holdPrompt.ask.password")
    assert.ok(password.lines.some((line) => line.key === "security.vault.agentWarning"))
    const open = step(password.state, { kind: "secret" }, false, null)
    assert.deepEqual(open.action, { kind: "open_session", holdId: "h1", minutes: 15 })
    assert.ok(!holdPromptEventJson({ kind: "secret" }).includes("text"), "the secret event carries no text")
    const wrong = step(open.state, { kind: "result", action: "session", accepted: false, error: "crypto" }, false, null)
    assert.deepEqual(wrong.lines[0], { key: "security.holdPrompt.passwordWrong", params: { left: "2" } })
    assert.equal(wrong.secret, true)
    const again = step(wrong.state, { kind: "secret" }, false, null)
    const opened = step(again.state, { kind: "result", action: "session", accepted: true, error: null }, false, NOW + 300_000)
    assert.equal(opened.ask, "security.holdPrompt.ask.code")
    const done = step(opened.state, { kind: "line", text: "K7PF" }, false, NOW + 300_000)
    assert.deepEqual(done.action, { kind: "approve", holdId: "h1", confirm: "K7PF", grant: null })
    assert.equal(done.release, "h1")
  })

  it("never treats a visible line as the password", () => {
    const closed = step("", { kind: "line", text: "approve" }, false, null)
    const password = step(closed.state, { kind: "line", text: "" }, false, null)
    const typed = step(password.state, { kind: "line", text: "hunter2" }, false, null)
    assert.equal(typed.action, null)
    assert.deepEqual(
      typed.lines.map((line) => line.key),
      ["security.holdPrompt.cancelled"]
    )
    assert.equal(typed.release, "h1")
  })

  it("never approves after a wrong code", () => {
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
    const longSession = JSON.stringify({
      ok: true,
      state: "{}",
      turn: {
        lines: [],
        ask: "x",
        action: { kind: "open_session", holdId: "h1", minutes: 600 },
        secret: false,
        engage: null,
        release: null
      }
    })
    assert.equal(decodeHoldPromptReply(longSession), null)
    const noSecretFlag = JSON.stringify({
      ok: true,
      state: "{}",
      turn: { lines: [], ask: "x", action: null, engage: null, release: null }
    })
    assert.equal(decodeHoldPromptReply(noSecretFlag), null)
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

  it("offers the step's words from Rust, never the code or the password (todo §38.P)", () => {
    const tokens = (state: string) =>
      decodeHoldPromptCandidates(wasmSecurityHoldPromptCandidates(state)).map((c) => c.token)
    assert.deepEqual(tokens(""), ["approve", "deny", "help"])
    const minutes = step("", { kind: "line", text: "approve" }, false, null)
    assert.deepEqual(tokens(minutes.state), ["5", "15", "cancel"])
    const password = step(minutes.state, { kind: "line", text: "5" }, false, null)
    assert.equal(password.secret, true)
    assert.deepEqual(tokens(password.state), [])
    const code = step("", { kind: "line", text: "approve" }, false, NOW + 60_000)
    assert.deepEqual(tokens(code.state), ["cancel"])
    assert.deepEqual(tokens("{bad"), [])
  })

  it("decodes candidate menus fail-closed", () => {
    assert.deepEqual(decodeHoldPromptCandidates('{"ok":false}'), [])
    assert.deepEqual(
      decodeHoldPromptCandidates(JSON.stringify({ ok: true, candidates: [{ token: "<b>", help: "x" }] })),
      []
    )
    assert.deepEqual(
      decodeHoldPromptCandidates(JSON.stringify({ ok: true, candidates: [{ token: "approve" }] })),
      []
    )
    assert.deepEqual(
      decodeHoldPromptCandidates(
        JSON.stringify({ ok: true, candidates: [{ token: "deny", help: "security.holdPrompt.cand.deny" }] })
      ),
      [{ token: "deny", help: "security.holdPrompt.cand.deny" }]
    )
  })
})
