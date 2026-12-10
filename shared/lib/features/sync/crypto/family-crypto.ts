import { base64UrlToBytes, bytesToBase64Url, randomBytes, utf8Decode, utf8Encode } from "./bytes.ts"
import type { SyncFamilyId, SyncSealedEnvelope } from "../types.ts"

const HKDF_INFO = utf8Encode("bmxt-family-sync-v1")
const SEED_BYTES = 32
const IV_BYTES = 12
const MAX_TTL_MS = 86_400_000
const ENVELOPE_ID_BYTES = 16
const ENVELOPE_AAD_TAG = "bmxt-env-v2"

/** EN: Only accepted sealed-envelope schema (v1 = unauthenticated header; rejected). */
export const SEALED_ENVELOPE_VERSION = 2 as const

/** EN: Why an envelope failed to open (callers surface `legacy` as an upgrade prompt). */
export type UnsealFailure = "legacy" | "invalid" | "expired" | "crypto"

export type UnsealResult<T> = { ok: true; value: T } | { ok: false; reason: UnsealFailure }

/** EN: Copy into a fresh ArrayBuffer-backed view for Web Crypto BufferSource typing. */
function asBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

export function generateFamilySeed(): { familyId: SyncFamilyId; seedB64: string } {
  const seed = randomBytes(SEED_BYTES)
  const familyIdBytes = randomBytes(16)
  return {
    familyId: bytesToBase64Url(familyIdBytes),
    seedB64: bytesToBase64Url(seed)
  }
}

export function parseSeedB64(seedB64: string): Uint8Array | null {
  const bytes = base64UrlToBytes(seedB64)
  if (bytes === null || bytes.length !== SEED_BYTES) {
    return null
  }
  return bytes
}

async function deriveAesKey(seed: Uint8Array): Promise<CryptoKey> {
  const seedBuf = asBufferSource(seed)
  const baseKey = await crypto.subtle.importKey("raw", seedBuf, "HKDF", false, ["deriveKey"])
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: asBufferSource(HKDF_INFO)
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
}

/**
 * EN: Header string bound to the ciphertext as AES-GCM AAD. Must match Rust `envelope_aad`.
 * JA: AES-GCM の AAD として暗号文に結び付けるヘッダー文字列。Rust の `envelope_aad` と一致させる。
 */
export function envelopeAad(envelope: Omit<SyncSealedEnvelope, "ciphertextB64" | "ivB64">): string {
  const fields = [
    ENVELOPE_AAD_TAG,
    envelope.envelopeId,
    envelope.familyId,
    envelope.fromDeviceId,
    envelope.toDeviceId,
    envelope.kind,
    envelope.createdAt,
    envelope.expiresAt
  ]
  return fields.join("\n")
}

export async function sealJsonPayload(options: {
  familyId: SyncFamilyId
  seedB64: string
  fromDeviceId: string
  toDeviceId: string
  kind: "signal" | "command"
  payload: unknown
  ttlMs: number
  nowMs?: number
}): Promise<SyncSealedEnvelope | null> {
  const seed = parseSeedB64(options.seedB64)
  if (seed === null) {
    return null
  }
  const now = options.nowMs ?? Date.now()
  if (!Number.isFinite(options.ttlMs) || options.ttlMs <= 0 || options.ttlMs > MAX_TTL_MS) {
    return null
  }
  const key = await deriveAesKey(seed)
  const iv = asBufferSource(randomBytes(IV_BYTES))
  const header = {
    version: SEALED_ENVELOPE_VERSION,
    envelopeId: bytesToBase64Url(randomBytes(ENVELOPE_ID_BYTES)),
    familyId: options.familyId,
    fromDeviceId: options.fromDeviceId,
    toDeviceId: options.toDeviceId,
    kind: options.kind,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + options.ttlMs).toISOString()
  }
  const aad = asBufferSource(utf8Encode(envelopeAad(header)))
  const plain = asBufferSource(utf8Encode(JSON.stringify(options.payload)))
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    plain
  )
  return {
    ...header,
    ciphertextB64: bytesToBase64Url(new Uint8Array(cipherBuf)),
    ivB64: bytesToBase64Url(iv)
  }
}

/**
 * EN: Verify schema (v2 only), expiry, and AAD, then decrypt. Replay tracking is the caller's job.
 * JA: スキーマ（v2 のみ）・期限・AAD を検証して復号する。再送の追跡は呼び出し側。
 */
export async function unsealJsonPayloadDetailed<T>(
  envelope: SyncSealedEnvelope,
  seedB64: string,
  nowMs: number = Date.now()
): Promise<UnsealResult<T>> {
  const version: unknown = (envelope as { version?: unknown }).version
  if (version === 1) {
    return { ok: false, reason: "legacy" }
  }
  if (version !== SEALED_ENVELOPE_VERSION) {
    return { ok: false, reason: "invalid" }
  }
  const envelopeIdBytes =
    typeof envelope.envelopeId === "string" ? base64UrlToBytes(envelope.envelopeId) : null
  if (envelopeIdBytes === null || envelopeIdBytes.length !== ENVELOPE_ID_BYTES) {
    return { ok: false, reason: "invalid" }
  }
  if (isEnvelopeExpired(envelope, nowMs)) {
    return { ok: false, reason: "expired" }
  }
  const seed = parseSeedB64(seedB64)
  if (seed === null) {
    return { ok: false, reason: "invalid" }
  }
  const iv = base64UrlToBytes(envelope.ivB64)
  const cipher = base64UrlToBytes(envelope.ciphertextB64)
  if (iv === null || cipher === null || iv.length !== IV_BYTES) {
    return { ok: false, reason: "invalid" }
  }
  try {
    const key = await deriveAesKey(seed)
    const aad = asBufferSource(utf8Encode(envelopeAad(envelope)))
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: asBufferSource(iv), additionalData: aad },
      key,
      asBufferSource(cipher)
    )
    const text = utf8Decode(new Uint8Array(plainBuf))
    return { ok: true, value: JSON.parse(text) as T }
  } catch {
    return { ok: false, reason: "crypto" }
  }
}

export async function unsealJsonPayload<T>(
  envelope: SyncSealedEnvelope,
  seedB64: string,
  nowMs: number = Date.now()
): Promise<T | null> {
  const result = await unsealJsonPayloadDetailed<T>(envelope, seedB64, nowMs)
  if (!result.ok) {
    return null
  }
  return result.value
}

export function isEnvelopeExpired(envelope: SyncSealedEnvelope, nowMs: number = Date.now()): boolean {
  const exp = Date.parse(envelope.expiresAt)
  if (!Number.isFinite(exp)) {
    return true
  }
  return exp <= nowMs
}
