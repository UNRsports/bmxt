import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { INVITE_V2_PREFIX } from "../../../../shared/lib/features/sync/discovery/invite-codec.ts"
import {
  buildFamilyInviteFileJson,
  familyInviteFileName,
  parseFamilyInviteFileText,
  FAMILY_INVITE_FILE_KIND,
  FAMILY_INVITE_FILE_VERSION
} from "../../../../shared/lib/features/sync/handshake/file/invite-file.ts"
import { formatBmxtTicketStamp } from "../../../../shared/lib/features/sync/handshake/file/ticket-stamp.ts"

const CODE = `${INVITE_V2_PREFIX}QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODkwYWJjZGVmZ2hpams`

describe("invite-file", () => {
  it("names invite files with a sortable timestamp", () => {
    const at = new Date(2026, 10, 17, 11, 42, 5)
    assert.equal(formatBmxtTicketStamp(at), "20261117-114205")
    assert.equal(familyInviteFileName(at), "bmxt-20261117-114205-invite.json")
  })

  it("round-trips a structured invite JSON file", () => {
    const code = CODE
    const json = buildFamilyInviteFileJson({ code })
    assert.ok(json)
    const parsed = parseFamilyInviteFileText(json!)
    assert.equal(parsed.ok, true)
    if (!parsed.ok) {
      return
    }
    assert.equal(parsed.code, code)
    const asObject = JSON.parse(json!) as Record<string, unknown>
    assert.equal(asObject.v, FAMILY_INVITE_FILE_VERSION)
    assert.equal(asObject.kind, FAMILY_INVITE_FILE_KIND)
  })

  it("accepts a bare invite token as file body", () => {
    const code = CODE
    const parsed = parseFamilyInviteFileText(`  ${code}\n`)
    assert.equal(parsed.ok, true)
    if (!parsed.ok) {
      return
    }
    assert.equal(parsed.code, code)
  })

  it("rejects wrong kind and short codes", () => {
    assert.equal(
      parseFamilyInviteFileText(
        JSON.stringify({
          v: 1,
          kind: "other",
          code: CODE
        })
      ).ok,
      false
    )
    assert.equal(buildFamilyInviteFileJson({ code: `${INVITE_V2_PREFIX}ab` }), null)
  })

  it("refuses legacy bmxt1. invites with a distinct reason", () => {
    const parsed = parseFamilyInviteFileText(
      JSON.stringify({ v: 1, kind: FAMILY_INVITE_FILE_KIND, code: "bmxt1.aaaaaaaaaaaaaaaaaaaa" })
    )
    assert.deepEqual(parsed, { ok: false, reason: "legacyCode" })
    assert.equal(buildFamilyInviteFileJson({ code: "bmxt1.aaaaaaaaaaaaaaaaaaaa" }), null)
  })
})
