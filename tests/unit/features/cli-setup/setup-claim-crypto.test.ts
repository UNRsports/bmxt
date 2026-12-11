import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import {
  base64UrlToBytes,
  bytesToBase64Url
} from "../../../../shared/lib/features/sync/crypto/bytes.ts"
import {
  claimTokenDigest,
  deriveSetupKeys,
  deriveSetupKeysFromShared,
  isWellFormedClaimToken,
  isWellFormedP256Public,
  setupTranscriptHash
} from "../../../../shared/lib/features/cli-setup/setup-claim-crypto.ts"

const here = dirname(fileURLToPath(import.meta.url))
const vectorPath = join(here, "../../../../_context/cli-peer/fixtures/setup-claim-vector.json")

type Vector = {
  token: string
  tokenDigestHex: string
  extPrivateHex: string
  extPublicB64: string
  daemonPrivateHex: string
  daemonPublicB64: string
  sharedXHex: string
  transcriptHex: string
  sas: string
}

function loadVector(): Vector {
  return JSON.parse(readFileSync(vectorPath, "utf8")) as Vector
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

function unhex(raw: string): Uint8Array {
  const out = new Uint8Array(raw.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

async function importExtPrivate(v: Vector): Promise<CryptoKey> {
  const pub = base64UrlToBytes(v.extPublicB64)!
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: bytesToBase64Url(unhex(v.extPrivateHex)),
      x: bytesToBase64Url(pub.slice(1, 33)),
      y: bytesToBase64Url(pub.slice(33, 65))
    },
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"]
  )
}

describe("setup-claim-crypto", () => {
  it("matches the committed cross-language vector", async () => {
    const v = loadVector()
    const digest = await claimTokenDigest(v.token)
    assert.equal(hex(digest), v.tokenDigestHex)
    const extPub = base64UrlToBytes(v.extPublicB64)!
    const daemonPub = base64UrlToBytes(v.daemonPublicB64)!
    const transcript = await setupTranscriptHash(digest, extPub, daemonPub)
    assert.equal(hex(transcript), v.transcriptHex)
    const keys = await deriveSetupKeysFromShared(unhex(v.sharedXHex), digest, extPub, daemonPub)
    assert.equal(keys.sas, v.sas)
  })

  it("derives the same SAS through WebCrypto ECDH", async () => {
    const v = loadVector()
    const privateKey = await importExtPrivate(v)
    const keys = await deriveSetupKeys({
      ephemeral: { privateKey, publicB64: v.extPublicB64 },
      token: v.token,
      daemonPublicB64: v.daemonPublicB64
    })
    assert.ok(keys)
    assert.equal(keys!.sas, v.sas)
  })

  it("validates token and public key shapes", () => {
    const v = loadVector()
    assert.equal(isWellFormedClaimToken(v.token), true)
    assert.equal(isWellFormedClaimToken("short"), false)
    assert.equal(isWellFormedClaimToken(`${v.token}A`), false)
    assert.equal(isWellFormedP256Public(v.daemonPublicB64), true)
    assert.equal(isWellFormedP256Public("AAAA"), false)
  })
})
