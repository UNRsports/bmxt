/**
 * EN: Generate Family auth (seal) fixtures matching shared/lib/features/sync/crypto/family-crypto.ts.
 * JA: family-crypto.ts と同じ Family 認証（seal）アルゴリズムでフィクスチャを生成する。
 *
 * Usage: node scripts/cli-peer/gen-family-fixtures.mjs
 */
import { hkdfSync, createCipheriv, createDecipheriv, createECDH, createHash } from "node:crypto"
import { writeFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, "../..")
const OUT_DIRS = [
  join(ROOT, "_context/cli-peer/fixtures"),
  join(ROOT, "shared/crates/bmxt-family/tests/fixtures")
]

const HKDF_INFO = Buffer.from("bmxt-family-sync-v1", "utf8")
const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

function bytesToBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
}

function base64UrlToBytes(raw) {
  const padded = raw + "=".repeat((4 - (raw.length % 4)) % 4)
  const b64 = padded.replace(/-/g, "+").replace(/_/g, "/")
  return Buffer.from(b64, "base64")
}

/** Deterministic seed/iv for committed fixtures (not for production). */
const SEED = Buffer.from(
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "hex"
)
const IV = Buffer.from("00112233445566778899aabb", "hex")
const FAMILY_ID = bytesToBase64Url(Buffer.from("family-id-16byte!", "utf8"))
const FROM_DEVICE = bytesToBase64Url(Buffer.from("device-aaa-bytes!", "utf8"))
const TO_DEVICE = "*"

const plain = {
  v: 1,
  role: "offer",
  sessionId: "sessABCDEF12",
  fromDeviceId: FROM_DEVICE,
  fromDisplayName: "terminal@sessAB",
  familyId: FAMILY_ID,
  sdp: "v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n",
  ice: ['{"candidate":"candidate:1 1 udp 1 127.0.0.1 9 typ host","sdpMid":"0","sdpMLineIndex":0}']
}

const now = Date.parse("2026-01-15T12:00:00.000Z")
const ttlMs = 30 * 60 * 1000

const ENVELOPE_ID = bytesToBase64Url(Buffer.from("envelope-id-16b!", "utf8"))

const header = {
  version: 2,
  envelopeId: ENVELOPE_ID,
  familyId: FAMILY_ID,
  fromDeviceId: FROM_DEVICE,
  toDeviceId: TO_DEVICE,
  kind: "signal",
  createdAt: new Date(now).toISOString(),
  expiresAt: new Date(now + ttlMs).toISOString()
}

/** EN: Must match `envelope_aad` (Rust) / `envelopeAad` (TS). */
const aad = Buffer.from(
  [
    "bmxt-env-v2",
    header.envelopeId,
    header.familyId,
    header.fromDeviceId,
    header.toDeviceId,
    header.kind,
    header.createdAt,
    header.expiresAt
  ].join("\n"),
  "utf8"
)

const key = hkdfSync("sha256", SEED, Buffer.alloc(0), HKDF_INFO, 32)
const cipher = createCipheriv("aes-256-gcm", key, IV)
cipher.setAAD(aad)
const ciphertext = Buffer.concat([
  cipher.update(Buffer.from(JSON.stringify(plain), "utf8")),
  cipher.final(),
  cipher.getAuthTag()
])

const envelope = {
  ...header,
  ciphertextB64: bytesToBase64Url(ciphertext),
  ivB64: bytesToBase64Url(IV)
}

const handshakeCode = `bmxt-rtc1.${bytesToBase64Url(Buffer.from(JSON.stringify(envelope), "utf8"))}`

const sealedDoc = {
  nowMs: now,
  aad: aad.toString("utf8"),
  seedB64: bytesToBase64Url(SEED),
  familyId: FAMILY_ID,
  fromDeviceId: FROM_DEVICE,
  envelope,
  plain,
  handshakeCode
}

const ping = {
  type: "ping",
  id: "ping-fixture-001",
  from: FROM_DEVICE,
  at: now
}

const ack = {
  type: "ack",
  id: "ack-fixture-001",
  replyTo: "ping-fixture-001",
  from: FROM_DEVICE,
  at: now + 12
}

const invite = {
  version: 1,
  familyId: FAMILY_ID,
  seedB64: bytesToBase64Url(SEED),
  fromDeviceId: FROM_DEVICE,
  fromDisplayName: "terminal@sessAB"
}
const inviteCode = `bmxt1.${bytesToBase64Url(Buffer.from(JSON.stringify(invite), "utf8"))}`

/**
 * EN: `bmxt setup` claim vector — must match Rust `setup_claim.rs` / TS `setup-claim-crypto.ts`.
 *     transcript = SHA-256("bmxt-setup-claim-v1" || 0x00 || SHA-256(token) || extPub || daemonPub)
 *     sas = HKDF(salt=transcript, ikm=ECDH x, info="bmxt-setup-sas-v1", 4) as u32 BE % 1e6
 */
const CLAIM_TOKEN = bytesToBase64Url(Buffer.alloc(32, 0xab))
const EXT_PRIVATE = Buffer.alloc(32, 0x11)
const DAEMON_PRIVATE = Buffer.alloc(32, 0x22)
const extEcdh = createECDH("prime256v1")
extEcdh.setPrivateKey(EXT_PRIVATE)
const daemonEcdh = createECDH("prime256v1")
daemonEcdh.setPrivateKey(DAEMON_PRIVATE)
const extPublic = extEcdh.getPublicKey(null, "uncompressed")
const daemonPublic = daemonEcdh.getPublicKey(null, "uncompressed")
const sharedX = daemonEcdh.computeSecret(extPublic)
const tokenDigest = createHash("sha256").update(CLAIM_TOKEN, "utf8").digest()
const transcript = createHash("sha256")
  .update(Buffer.from("bmxt-setup-claim-v1", "utf8"))
  .update(Buffer.from([0]))
  .update(tokenDigest)
  .update(extPublic)
  .update(daemonPublic)
  .digest()
const sasBytes = Buffer.from(
  hkdfSync("sha256", sharedX, transcript, Buffer.from("bmxt-setup-sas-v1", "utf8"), 4)
)
const sas = String(sasBytes.readUInt32BE(0) % 1_000_000).padStart(6, "0")
const keyBytes = Buffer.from(
  hkdfSync("sha256", sharedX, transcript, Buffer.from("bmxt-setup-key-v1", "utf8"), 32)
)
const setupClaimVector = {
  token: CLAIM_TOKEN,
  tokenDigestHex: tokenDigest.toString("hex"),
  extPrivateHex: EXT_PRIVATE.toString("hex"),
  extPublicB64: bytesToBase64Url(extPublic),
  daemonPrivateHex: DAEMON_PRIVATE.toString("hex"),
  daemonPublicB64: bytesToBase64Url(daemonPublic),
  sharedXHex: sharedX.toString("hex"),
  transcriptHex: transcript.toString("hex"),
  sas,
  keyHex: keyBytes.toString("hex")
}

for (const dir of OUT_DIRS) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, "setup-claim-vector.json"),
    `${JSON.stringify(setupClaimVector, null, 2)}\n`
  )
  writeFileSync(join(dir, "sealed-handshake.json"), `${JSON.stringify(sealedDoc, null, 2)}\n`)
  writeFileSync(join(dir, "ping.json"), `${JSON.stringify(ping, null, 2)}\n`)
  writeFileSync(join(dir, "ack.json"), `${JSON.stringify(ack, null, 2)}\n`)
  writeFileSync(
    join(dir, "invite.json"),
    `${JSON.stringify({ invite, inviteCode }, null, 2)}\n`
  )
}

// Sanity: decrypt must recover plain
const decipher = createDecipheriv("aes-256-gcm", key, IV)
decipher.setAAD(aad)
const tag = ciphertext.subarray(ciphertext.length - 16)
const body = ciphertext.subarray(0, ciphertext.length - 16)
decipher.setAuthTag(tag)
const recovered = Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8")
if (recovered !== JSON.stringify(plain)) {
  throw new Error("fixture self-check failed")
}

void base64UrlToBytes

console.log("Wrote fixtures to:")
for (const dir of OUT_DIRS) {
  console.log(`  ${dir}`)
}
