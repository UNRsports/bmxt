import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  INVITE_V2_PREFIX,
  scanInviteToken
} from "../../../../shared/lib/features/sync/discovery/invite-codec.ts"

const BODY = "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODkwYWJjZGVmZ2hpams"

describe("sync invite codec (v2, todo §36)", () => {
  it("finds a bmxt-inv2. token in a bare paste or a CLI line", () => {
    const code = `${INVITE_V2_PREFIX}${BODY}`
    assert.deepEqual(scanInviteToken(code), { kind: "v2", code })
    assert.deepEqual(scanInviteToken(`sync -pair ${code}`), { kind: "v2", code })
  })

  it("joins terminal-wrapped whitespace", () => {
    const code = `${INVITE_V2_PREFIX}${BODY}`
    const wrapped = `${code.slice(0, 24)}\n ${code.slice(24)}`
    assert.deepEqual(scanInviteToken(wrapped), { kind: "v2", code })
  })

  it("recognises the legacy bmxt1. prefix only to refuse it", () => {
    assert.deepEqual(scanInviteToken("bmxt1.eyJ2ZXJzaW9uIjoxfQ"), { kind: "legacy" })
  })

  it("rejects garbage, short codes and non-base64url bodies", () => {
    assert.deepEqual(scanInviteToken(""), { kind: "invalid" })
    assert.deepEqual(scanInviteToken("not-an-invite"), { kind: "invalid" })
    assert.deepEqual(scanInviteToken(`${INVITE_V2_PREFIX}ab`), { kind: "invalid" })
    assert.deepEqual(scanInviteToken(`${INVITE_V2_PREFIX}${BODY}!<script>`), { kind: "invalid" })
  })
})
