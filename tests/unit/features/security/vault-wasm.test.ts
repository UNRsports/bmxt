/**
 * EN: Password vault over the product WASM (todo §36) against the committed Node fixtures
 *     (`scripts/cli-peer/gen-family-fixtures.mjs`): vault open, invite v2, grant MACs, generations.
 * JA: 製品 WASM 経由のパスワード金庫（todo §36）をコミット済み Node フィクスチャと突き合わせる。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  wasmVaultApprovalActive,
  wasmVaultApprovalExpiry,
  wasmVaultCreate,
  wasmVaultCurrentGeneration,
  wasmVaultGrantsMac,
  wasmVaultGrantsVerify,
  wasmVaultInviteInspect,
  wasmVaultInviteOpen,
  wasmVaultInviteSeal,
  wasmVaultKeyGeneration,
  wasmVaultOpen,
  wasmVaultReseal,
  wasmVaultValidatePassword
} from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import { FAMILY_KEY_GENERATION } from "../../../../shared/lib/features/sync/crypto/family-crypto.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDir = join(here, "../../../../_context/cli-peer/fixtures")

type Json = Record<string, unknown>

function loadJson(name: string): Json {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8")) as Json
}

function reply(raw: string): Json {
  const parsed: unknown = JSON.parse(raw)
  assert.ok(parsed !== null && typeof parsed === "object")
  return parsed as Json
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url")
}

describe("vault WASM (§36)", () => {
  before(async () => {
    await ensureBmxtCoreForTests()
  })

  it("reports the same key generation as TS", () => {
    assert.equal(wasmVaultCurrentGeneration(), FAMILY_KEY_GENERATION)
    assert.equal(wasmVaultKeyGeneration('{"version":2}'), 1)
    assert.equal(wasmVaultKeyGeneration('{"keyGen":3}'), 3)
    assert.equal(wasmVaultKeyGeneration("not json"), -1)
  })

  it("opens the committed vault fixture and refuses a wrong password", () => {
    const fixture = loadJson("vault.json")
    const opened = reply(wasmVaultOpen(String(fixture.password), JSON.stringify(fixture.doc)))
    assert.equal(opened.ok, true)
    assert.deepEqual(opened.keys, fixture.keys)
    assert.equal(opened.familyId, fixture.familyId)
    assert.equal(opened.seedB64, fixture.seedB64)
    const wrong = reply(wasmVaultOpen("wrong password!", JSON.stringify(fixture.doc)))
    assert.deepEqual(wrong, { ok: false, error: "crypto" })
    const older = reply(wasmVaultOpen(String(fixture.password), JSON.stringify({ ...(fixture.doc as Json), keyGen: 1 })))
    assert.equal(older.ok, false)
    assert.equal(older.error, "older_generation")
  })

  it("opens the committed invite with the password and refuses bmxt1.", () => {
    const fixture = loadJson("invite.json")
    const inspected = reply(wasmVaultInviteInspect(String(fixture.inviteCode)))
    assert.deepEqual(inspected, { ok: true, keyGen: FAMILY_KEY_GENERATION })
    const opened = reply(wasmVaultInviteOpen(String(fixture.password), String(fixture.inviteCode)))
    assert.equal(opened.ok, true)
    assert.deepEqual(opened.plain, fixture.invite)
    const legacy = reply(wasmVaultInviteInspect(String(fixture.legacyInviteCode)))
    assert.deepEqual(legacy, { ok: false, error: "legacy_invite" })
  })

  it("verifies committed grant MACs and rejects tampering", () => {
    const fixture = loadJson("grants-mac.json")
    const key = String(fixture.grantsKey)
    const peer = fixture.peer as Json
    const windowCase = fixture.window as Json
    assert.equal(wasmVaultGrantsVerify(key, "peer", JSON.stringify(peer.grants), String(peer.mac)), true)
    assert.equal(
      wasmVaultGrantsVerify(key, "window", JSON.stringify(windowCase.grants), String(windowCase.mac)),
      true
    )
    const mac = reply(wasmVaultGrantsMac(key, "peer", JSON.stringify(peer.grants)))
    assert.deepEqual(mac, { ok: true, mac: peer.mac })
    const tampered = { ...(peer.grants as Json), extra: { dom: true, capture: true } }
    assert.equal(wasmVaultGrantsVerify(key, "peer", JSON.stringify(tampered), String(peer.mac)), false)
    assert.equal(wasmVaultGrantsVerify(key, "window", JSON.stringify(peer.grants), String(peer.mac)), false)
  })

  it("creates, reseals, and issues an invite another device opens with the password", () => {
    const password = "a fresh family password"
    const random = b64(crypto.getRandomValues(new Uint8Array(28)))
    const created = reply(wasmVaultCreate(password, "null", random))
    assert.equal(created.ok, true)
    assert.equal(created.familyId, null)
    const doc = JSON.stringify(created.doc)
    const keys = JSON.stringify(created.keys)

    const family = { familyId: "ZmFtaWx5LWlkLTE2Ynl0ZSE", seedB64: b64(new Uint8Array(32).fill(3)) }
    const resealed = reply(
      wasmVaultReseal(keys, doc, JSON.stringify(family), b64(crypto.getRandomValues(new Uint8Array(12))))
    )
    assert.equal(resealed.ok, true)
    const reopened = reply(wasmVaultOpen(password, JSON.stringify(resealed.doc)))
    assert.equal(reopened.familyId, family.familyId)
    assert.equal(reopened.seedB64, family.seedB64)

    const plain = { ...family, fromDeviceId: "ZGV2aWNlLWFhYS1ieXRlcyE", fromDisplayName: "laptop" }
    const sealed = reply(
      wasmVaultInviteSeal(
        keys,
        JSON.stringify(resealed.doc),
        JSON.stringify(plain),
        b64(crypto.getRandomValues(new Uint8Array(12)))
      )
    )
    assert.equal(sealed.ok, true)
    const joined = reply(wasmVaultInviteOpen(password, String(sealed.code)))
    assert.deepEqual(joined.plain, plain)
    assert.equal(reply(wasmVaultInviteOpen("another password", String(sealed.code))).ok, false)
  })

  it("validates new passwords and approval sessions", () => {
    assert.deepEqual(reply(wasmVaultValidatePassword("short")), { ok: false, error: "password_too_short" })
    assert.deepEqual(reply(wasmVaultValidatePassword("long enough pass")), { ok: true })
    const now = 1_768_478_400_000
    const expiry = reply(wasmVaultApprovalExpiry(5, now))
    assert.deepEqual(expiry, { ok: true, expiresAtMs: now + 5 * 60_000 })
    assert.equal(reply(wasmVaultApprovalExpiry(60, now)).ok, false)
    assert.equal(wasmVaultApprovalActive(now + 60_000, now), true)
    assert.equal(wasmVaultApprovalActive(now + 16 * 60_000, now), false)
    assert.equal(wasmVaultApprovalActive(-1, now), false)
  })
})
