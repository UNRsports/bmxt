import { exceedsUtf8Bytes, utf8ByteLength } from "../../../format/utf8-text.ts"
import { base64UrlToBytes, bytesToBase64Url, utf8Decode, utf8Encode } from "../../crypto/bytes.ts"
import {
  sealJsonPayload,
  unsealJsonPayloadDetailed,
  type UnsealFailure
} from "../../crypto/family-crypto.ts"
import type { SyncDeviceId, SyncFamilyId, SyncSealedEnvelope } from "../../types.ts"

export const RTC_HANDSHAKE_PREFIX = "bmxt-rtc1."

export type RtcHandshakeRole = "offer" | "answer"

export type RtcHandshakePlain = {
  v: 1
  role: RtcHandshakeRole
  sessionId: string
  fromDeviceId: SyncDeviceId
  fromDisplayName: string
  familyId: SyncFamilyId
  /** EN: Optional addressee for reconnect codes; omit or "*" = any Family member. */
  toDeviceId?: SyncDeviceId
  sdp: string
  ice: string[]
}

/** EN: Default TTL for manual / setup handshake codes (30 minutes). */
export const RTC_HANDSHAKE_TTL_MS_DEFAULT = 30 * 60 * 1000
/** EN: Shorter TTL for sync -connect reconnect codes (5 minutes). */
export const RTC_HANDSHAKE_TTL_MS_CONNECT = 5 * 60 * 1000

const MAX_CODE_BYTES = 48_000
const MAX_SDP_BYTES = 32_000
const MAX_ICE = 64
const MAX_ICE_ITEM_BYTES = 4096

function isHandshakePlain(value: unknown): value is RtcHandshakePlain {
  if (value === null || typeof value !== "object") {
    return false
  }
  const o = value as Record<string, unknown>
  if (o.v !== 1) {
    return false
  }
  if (o.role !== "offer" && o.role !== "answer") {
    return false
  }
  if (typeof o.sessionId !== "string" || utf8ByteLength(o.sessionId) < 8 || exceedsUtf8Bytes(o.sessionId, 64)) {
    return false
  }
  if (typeof o.fromDeviceId !== "string" || o.fromDeviceId.length < 8) {
    return false
  }
  if (typeof o.fromDisplayName !== "string") {
    return false
  }
  if (typeof o.familyId !== "string" || o.familyId.length < 8) {
    return false
  }
  if (o.toDeviceId !== undefined) {
    if (typeof o.toDeviceId !== "string" || o.toDeviceId.length < 8) {
      return false
    }
  }
  if (typeof o.sdp !== "string" || o.sdp.length === 0 || exceedsUtf8Bytes(o.sdp, MAX_SDP_BYTES)) {
    return false
  }
  if (!Array.isArray(o.ice) || o.ice.length > MAX_ICE) {
    return false
  }
  for (const item of o.ice) {
    if (typeof item !== "string" || item.length === 0 || exceedsUtf8Bytes(item, MAX_ICE_ITEM_BYTES)) {
      return false
    }
  }
  return true
}

/**
 * EN: Family-seal a WebRTC offer/answer into a copy-pasteable text code (Brave-like).
 * JA: WebRTC offer/answer を Family 認証で保護し、コピペ用テキストコードにする（Brave 風）。
 */
export async function formatRtcHandshakeCode(args: {
  familyId: SyncFamilyId
  seedB64: string
  fromDeviceId: SyncDeviceId
  plain: RtcHandshakePlain
  /** EN: Envelope addressee; defaults to plain.toDeviceId or "*". */
  toDeviceId?: SyncDeviceId | "*"
  ttlMs?: number
}): Promise<string | null> {
  const toDeviceId =
    args.toDeviceId ??
    (typeof args.plain.toDeviceId === "string" ? args.plain.toDeviceId : "*")
  const ttlMs = args.ttlMs ?? RTC_HANDSHAKE_TTL_MS_DEFAULT
  const envelope = await sealJsonPayload({
    familyId: args.familyId,
    seedB64: args.seedB64,
    fromDeviceId: args.fromDeviceId,
    toDeviceId,
    kind: "signal",
    payload: args.plain,
    ttlMs
  })
  if (envelope === null) {
    return null
  }
  const packed = bytesToBase64Url(utf8Encode(JSON.stringify(envelope)))
  const code = `${RTC_HANDSHAKE_PREFIX}${packed}`
  if (exceedsUtf8Bytes(code, MAX_CODE_BYTES)) {
    return null
  }
  return code
}

/** EN: Strip whitespace so terminal-wrapped paste still parses. */
export function compactRtcHandshakeCode(raw: string): string {
  return raw.replace(/\s+/g, "")
}

export type ParsedRtcHandshake = {
  plain: RtcHandshakePlain
  envelope: SyncSealedEnvelope
}

export type RtcHandshakeParseResult =
  | { ok: true; parsed: ParsedRtcHandshake }
  | { ok: false; reason: UnsealFailure }

/**
 * EN: Decode + unseal (v2 · expiry · AAD). Pure — receivers apply `EnvelopeReplayGuard` themselves.
 * JA: デコードと復号（v2・期限・AAD）。純粋関数。受信側が `EnvelopeReplayGuard` を適用する。
 */
export async function parseRtcHandshakeCodeDetailed(
  raw: string,
  seedB64: string,
  nowMs: number = Date.now()
): Promise<RtcHandshakeParseResult> {
  const trimmed = compactRtcHandshakeCode(raw)
  if (!trimmed.startsWith(RTC_HANDSHAKE_PREFIX)) {
    return { ok: false, reason: "invalid" }
  }
  if (exceedsUtf8Bytes(trimmed, MAX_CODE_BYTES)) {
    return { ok: false, reason: "invalid" }
  }
  const body = trimmed.slice(RTC_HANDSHAKE_PREFIX.length)
  if (body.length === 0) {
    return { ok: false, reason: "invalid" }
  }
  let envelope: SyncSealedEnvelope
  try {
    const bytes = base64UrlToBytes(body)
    if (bytes === null) {
      return { ok: false, reason: "invalid" }
    }
    const parsed: unknown = JSON.parse(utf8Decode(bytes))
    if (parsed === null || typeof parsed !== "object") {
      return { ok: false, reason: "invalid" }
    }
    const o = parsed as Record<string, unknown>
    if (
      typeof o.familyId !== "string" ||
      typeof o.fromDeviceId !== "string" ||
      typeof o.ciphertextB64 !== "string" ||
      typeof o.ivB64 !== "string"
    ) {
      return { ok: false, reason: "invalid" }
    }
    envelope = parsed as SyncSealedEnvelope
  } catch {
    return { ok: false, reason: "invalid" }
  }
  const opened = await unsealJsonPayloadDetailed<unknown>(envelope, seedB64, nowMs)
  if (opened.ok === false) {
    return { ok: false, reason: opened.reason }
  }
  const plain = opened.value
  if (!isHandshakePlain(plain)) {
    return { ok: false, reason: "invalid" }
  }
  if (plain.familyId !== envelope.familyId || plain.fromDeviceId !== envelope.fromDeviceId) {
    return { ok: false, reason: "invalid" }
  }
  return { ok: true, parsed: { plain, envelope } }
}

export async function parseRtcHandshakeCode(
  raw: string,
  seedB64: string,
  nowMs: number = Date.now()
): Promise<RtcHandshakePlain | null> {
  const result = await parseRtcHandshakeCodeDetailed(raw, seedB64, nowMs)
  if (!result.ok) {
    return null
  }
  return result.parsed.plain
}
