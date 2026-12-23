import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import {
  envelopeAad,
  FAMILY_KEY_GENERATION,
  generateFamilySeed,
  sealJsonPayload,
  unsealJsonPayloadDetailed
} from "../../../../shared/lib/features/sync/crypto/family-crypto.ts"
import { EnvelopeReplayGuard } from "../../../../shared/lib/features/sync/crypto/envelope-replay-guard.ts"
import { parseRtcHandshakeCodeDetailed } from "../../../../shared/lib/features/sync/handshake/common/rtc-handshake-codec.ts"
import type { SyncSealedEnvelope } from "../../../../shared/lib/features/sync/types.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixturePath = join(here, "../../../../_context/cli-peer/fixtures/sealed-handshake.json")

type SealedFixture = {
  nowMs: number
  aad: string
  seedB64: string
  envelope: SyncSealedEnvelope
  plain: unknown
  handshakeCode: string
}

function loadFixture(): SealedFixture {
  return JSON.parse(readFileSync(fixturePath, "utf8")) as SealedFixture
}

async function sample(nowMs: number): Promise<{ envelope: SyncSealedEnvelope; seedB64: string }> {
  const { familyId, seedB64 } = generateFamilySeed()
  const envelope = await sealJsonPayload({
    familyId,
    seedB64,
    fromDeviceId: "deviceAAAAAAAA",
    toDeviceId: "*",
    kind: "signal",
    payload: { k: "v" },
    ttlMs: 60_000,
    nowMs
  })
  assert.ok(envelope)
  return { envelope: envelope!, seedB64 }
}

describe("family-crypto v2", () => {
  it("matches the committed Rust/Node fixture (AAD + unseal + handshake code)", async () => {
    const doc = loadFixture()
    assert.equal(envelopeAad(doc.envelope), doc.aad)
    const opened = await unsealJsonPayloadDetailed(doc.envelope, doc.seedB64, doc.nowMs)
    assert.ok(opened.ok)
    assert.deepEqual(opened.ok ? opened.value : null, doc.plain)
    const parsed = await parseRtcHandshakeCodeDetailed(doc.handshakeCode, doc.seedB64, doc.nowMs)
    assert.ok(parsed.ok)
  })

  it("rejects expired, extended-expiry, tampered, and v1 envelopes", async () => {
    const now = 1_700_000_000_000
    const { envelope, seedB64 } = await sample(now)

    const expired = await unsealJsonPayloadDetailed(envelope, seedB64, now + 60_000)
    assert.deepEqual(expired, { ok: false, reason: "expired" })

    const extended = { ...envelope, expiresAt: new Date(now + 3_600_000).toISOString() }
    const extendedResult = await unsealJsonPayloadDetailed(extended, seedB64, now + 120_000)
    assert.deepEqual(extendedResult, { ok: false, reason: "crypto" })

    const retargeted = { ...envelope, toDeviceId: "deviceBBBBBBBB" }
    const retargetedResult = await unsealJsonPayloadDetailed(retargeted, seedB64, now)
    assert.deepEqual(retargetedResult, { ok: false, reason: "crypto" })

    const legacy = { ...envelope, version: 1 } as unknown as SyncSealedEnvelope
    const legacyResult = await unsealJsonPayloadDetailed(legacy, seedB64, now)
    assert.deepEqual(legacyResult, { ok: false, reason: "legacy" })
  })

  it("judges the key generation before decrypting (§36)", async () => {
    const now = 1_700_000_000_000
    const { envelope, seedB64 } = await sample(now)
    assert.equal(envelope.keyGen, FAMILY_KEY_GENERATION)
    assert.ok(envelopeAad(envelope).startsWith(`bmxt-env-v2\ng${FAMILY_KEY_GENERATION}\n`))

    const older = { ...envelope, keyGen: 1 }
    assert.deepEqual(await unsealJsonPayloadDetailed(older, "not-a-seed", now), {
      ok: false,
      reason: "older_generation"
    })
    const { keyGen: _dropped, ...withoutKeyGen } = envelope
    assert.deepEqual(
      await unsealJsonPayloadDetailed(withoutKeyGen as unknown as SyncSealedEnvelope, seedB64, now),
      { ok: false, reason: "older_generation" }
    )
    const newer = { ...envelope, keyGen: 3 }
    assert.deepEqual(await unsealJsonPayloadDetailed(newer, seedB64, now), {
      ok: false,
      reason: "newer_generation"
    })
    const bogus = { ...envelope, keyGen: 2.5 }
    assert.deepEqual(await unsealJsonPayloadDetailed(bogus, seedB64, now), { ok: false, reason: "invalid" })
  })

  it("replay guard rejects a second use until expiry", async () => {
    const now = 1_700_000_000_000
    const { envelope } = await sample(now)
    const guard = new EnvelopeReplayGuard()
    assert.equal(guard.checkAndRemember(envelope, now), true)
    assert.equal(guard.checkAndRemember(envelope, now + 1_000), false)
    assert.equal(guard.checkAndRemember(envelope, now + 60_001), true)
  })
})
