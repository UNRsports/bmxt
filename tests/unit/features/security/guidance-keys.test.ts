/**
 * EN: §35 C5 — receiver detail tokens map to sender guidance keys (mirrors CLI `hold_view.rs`).
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"
import {
  SECURITY_GUIDANCE_TOKEN_PREFIX,
  securityGuidanceKey,
  securityGuidanceToken
} from "../../../../shared/lib/features/security/sender/guidance-keys.ts"

const root = join(import.meta.dirname, "..", "..", "..", "..")

const RECEIVER_TOKENS = [
  "hold_denied",
  "hold_expired",
  "hold_rejected",
  "security_invalid_reason",
  "peer_grant_denied:dom",
  "peer_grant_denied:capture",
  "security_unknown_request",
  "security_invalid_request"
]

describe("security guidance keys", () => {
  it("maps every receiver token to an existing i18n key", () => {
    const messages = JSON.parse(
      readFileSync(
        join(root, "shared/lib/features/setting/i18n/namespaces/security.json"),
        "utf8"
      )
    ) as Record<string, { en: string; ja: string }>
    for (const token of RECEIVER_TOKENS) {
      const key = securityGuidanceKey(token)
      assert.ok(key !== null, token)
      assert.ok(messages[key] !== undefined, key)
      assert.ok(messages[key].en.includes("{device}"), key)
      assert.ok(messages[key].ja.includes("{device}"), key)
      if (token.startsWith("peer_grant_denied:")) {
        assert.ok(messages[key].en.includes("{localDevice}"), key)
        assert.ok(messages[key].ja.includes("{localDevice}"), key)
      }
    }
  })

  it("leaves other details alone", () => {
    assert.equal(securityGuidanceKey("tab not found"), null)
    assert.equal(securityGuidanceKey(null), null)
    assert.equal(securityGuidanceKey(undefined), null)
    assert.equal(securityGuidanceToken("dev-a", "timeout"), null)
  })

  it("builds a log token without separator injection", () => {
    assert.equal(
      securityGuidanceToken("dev|a", " hold_denied "),
      `${SECURITY_GUIDANCE_TOKEN_PREFIX}deva|hold_denied`
    )
  })

  it("matches the CLI hold_view token list", () => {
    const rust = readFileSync(join(root, "hosts/cli/src/security/hold_view.rs"), "utf8")
    for (const token of RECEIVER_TOKENS) {
      assert.ok(rust.includes(`"${token}"`), `hold_view.rs lacks ${token}`)
    }
  })
})
