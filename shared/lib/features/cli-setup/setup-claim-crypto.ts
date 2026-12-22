/**
 * EN: `bmxt setup` claim protocol (extension side) — ECDH P-256, 6-digit SAS, sealed result.
 *     Must match Rust `bmxt_family::setup_claim` (vectors: `_context/cli-peer/fixtures/setup-claim-vector.json`).
 * JA: `bmxt setup` の引き換えプロトコル（拡張側）。ECDH P-256・6 桁 SAS・暗号化結果。
 *     Rust `bmxt_family::setup_claim` と一致させる。
 */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { base64UrlToBytes, bytesToBase64Url, utf8Decode, utf8Encode } from "../sync/crypto/bytes.ts"

const CLAIM_TOKEN_BYTES = 32
const CLAIM_TOKEN_LEN = 43
const OPAQUE_ID_BYTES = 16
const P256_UNCOMPRESSED_LEN = 65
const IV_BYTES = 12

const TRANSCRIPT_TAG = utf8Encode("bmxt-setup-claim-v1")
const SAS_INFO = utf8Encode("bmxt-setup-sas-v1")
const KEY_INFO = utf8Encode("bmxt-setup-key-v1")
const RESULT_AAD_TAG = "bmxt-setup-result-v1"

export type SetupEphemeral = {
  privateKey: CryptoKey
  publicB64: string
}

export type SetupKeys = {
  sas: string
  key: CryptoKey
}

export type SetupSealedResult = {
  ivB64: string
  ciphertextB64: string
}

function asBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

export function isWellFormedClaimToken(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length !== CLAIM_TOKEN_LEN) {
    return false
  }
  const bytes = base64UrlToBytes(raw)
  return bytes !== null && bytes.length === CLAIM_TOKEN_BYTES
}

export function isWellFormedOpaqueId(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length === 0 || exceedsUtf8Bytes(raw, 32)) {
    return false
  }
  const bytes = base64UrlToBytes(raw)
  return bytes !== null && bytes.length === OPAQUE_ID_BYTES
}

export function isWellFormedP256Public(raw: unknown): raw is string {
  if (typeof raw !== "string" || exceedsUtf8Bytes(raw, 128)) {
    return false
  }
  const bytes = base64UrlToBytes(raw)
  return bytes !== null && bytes.length === P256_UNCOMPRESSED_LEN && bytes[0] === 0x04
}

export async function claimTokenDigest(token: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", asBufferSource(utf8Encode(token)))
  return new Uint8Array(digest)
}

export async function setupTranscriptHash(
  tokenDigest: Uint8Array,
  extPub: Uint8Array,
  daemonPub: Uint8Array
): Promise<Uint8Array> {
  const total = TRANSCRIPT_TAG.length + 1 + tokenDigest.length + extPub.length + daemonPub.length
  const buf = new Uint8Array(total)
  let offset = 0
  buf.set(TRANSCRIPT_TAG, offset)
  offset += TRANSCRIPT_TAG.length
  buf[offset] = 0
  offset += 1
  buf.set(tokenDigest, offset)
  offset += tokenDigest.length
  buf.set(extPub, offset)
  offset += extPub.length
  buf.set(daemonPub, offset)
  const digest = await crypto.subtle.digest("SHA-256", asBufferSource(buf))
  return new Uint8Array(digest)
}

async function hkdfBytes(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  lengthBytes: number
): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey("raw", asBufferSource(ikm), "HKDF", false, [
    "deriveBits"
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: asBufferSource(salt), info: asBufferSource(info) },
    base,
    lengthBytes * 8
  )
  return new Uint8Array(bits)
}

/**
 * EN: HKDF over the transcript → SAS (6 digits) + AES-256-GCM key (non-extractable).
 * JA: 記録に対する HKDF で SAS（6 桁）と AES-256-GCM 鍵（取り出し不可）を導出する。
 */
export async function deriveSetupKeysFromShared(
  sharedX: Uint8Array,
  tokenDigest: Uint8Array,
  extPub: Uint8Array,
  daemonPub: Uint8Array
): Promise<SetupKeys> {
  const transcript = await setupTranscriptHash(tokenDigest, extPub, daemonPub)
  const sasBytes = await hkdfBytes(sharedX, transcript, SAS_INFO, 4)
  const keyBytes = await hkdfBytes(sharedX, transcript, KEY_INFO, 32)
  const view = new DataView(sasBytes.buffer, sasBytes.byteOffset, sasBytes.byteLength)
  const sasNumber = view.getUint32(0, false) % 1_000_000
  const key = await crypto.subtle.importKey("raw", asBufferSource(keyBytes), "AES-GCM", false, [
    "decrypt"
  ])
  keyBytes.fill(0)
  return { sas: String(sasNumber).padStart(6, "0"), key }
}

export async function generateSetupEphemeral(): Promise<SetupEphemeral> {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, [
    "deriveBits"
  ])
  const rawPublic = await crypto.subtle.exportKey("raw", pair.publicKey)
  return { privateKey: pair.privateKey, publicB64: bytesToBase64Url(new Uint8Array(rawPublic)) }
}

/**
 * EN: ECDH with the daemon public key, then derive SAS + result key.
 * JA: daemon の公開鍵と ECDH し、SAS と結果鍵を導出する。
 */
export async function deriveSetupKeys(args: {
  ephemeral: SetupEphemeral
  token: string
  daemonPublicB64: string
}): Promise<SetupKeys | null> {
  if (!isWellFormedP256Public(args.daemonPublicB64)) {
    return null
  }
  const daemonPub = base64UrlToBytes(args.daemonPublicB64)
  const extPub = base64UrlToBytes(args.ephemeral.publicB64)
  if (daemonPub === null || extPub === null) {
    return null
  }
  try {
    const daemonKey = await crypto.subtle.importKey(
      "raw",
      asBufferSource(daemonPub),
      { name: "ECDH", namedCurve: "P-256" },
      false,
      []
    )
    const sharedBits = await crypto.subtle.deriveBits(
      { name: "ECDH", public: daemonKey },
      args.ephemeral.privateKey,
      256
    )
    const sharedX = new Uint8Array(sharedBits)
    const tokenDigest = await claimTokenDigest(args.token)
    const keys = await deriveSetupKeysFromShared(sharedX, tokenDigest, extPub, daemonPub)
    sharedX.fill(0)
    return keys
  } catch {
    return null
  }
}

export async function openSetupResult(
  keys: SetupKeys,
  claimId: string,
  sealed: SetupSealedResult
): Promise<unknown> {
  const iv = base64UrlToBytes(sealed.ivB64)
  const ciphertext = base64UrlToBytes(sealed.ciphertextB64)
  if (iv === null || ciphertext === null || iv.length !== IV_BYTES) {
    return null
  }
  try {
    const aad = utf8Encode(`${RESULT_AAD_TAG}\n${claimId}`)
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: asBufferSource(iv), additionalData: asBufferSource(aad) },
      keys.key,
      asBufferSource(ciphertext)
    )
    return JSON.parse(utf8Decode(new Uint8Array(plain))) as unknown
  } catch {
    return null
  }
}
