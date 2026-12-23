/**
 * EN: Pure compat evaluation — intentional NG fixtures target this module.
 * JA: 純関数の互換評価。意図的 NG fixture はこのモジュールを対象にする。
 */

import { exceedsUtf8Bytes } from "../../format/utf8-text.ts"
import {
  BMXT_CAPABILITY_ALLOWLIST,
  BMXT_COMPAT_FEATURE_ALLOWLIST,
  BMXT_COMPAT_FEATURES,
  BMXT_WIRE_PROTOCOL
} from "./constants.ts"
import type { CompatAdvert, CompatVerdict } from "./types.ts"

/** EN: Longest feature / capability token, in UTF-8 bytes. */
const COMPAT_TOKEN_MAX_BYTES = 64

/**
 * EN: Normalize peer feature list — drop unknown tokens; sort uniquely.
 * JA: peer 機能一覧を正規化（未知トークン破棄・一意ソート）。
 */
export function normalizePeerFeatures(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) {
    return null
  }
  if (!Array.isArray(raw)) {
    return null
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== "string") {
      continue
    }
    const token = item.trim()
    if (token.length === 0 || exceedsUtf8Bytes(token, COMPAT_TOKEN_MAX_BYTES)) {
      continue
    }
    if (!BMXT_COMPAT_FEATURE_ALLOWLIST.has(token)) {
      continue
    }
    if (seen.has(token)) {
      continue
    }
    seen.add(token)
    out.push(token)
  }
  out.sort()
  return out
}

/**
 * EN: Normalize peer capability list — drop unknown tokens; sort uniquely.
 * JA: peer capability 一覧を正規化（未知トークン破棄・一意ソート）。
 */
export function normalizePeerCapabilities(raw: unknown): string[] | null {
  if (raw === null || raw === undefined || !Array.isArray(raw)) {
    return null
  }
  const out = new Set<string>()
  for (const item of raw) {
    if (typeof item !== "string") {
      continue
    }
    const token = item.trim()
    if (token.length === 0 || exceedsUtf8Bytes(token, COMPAT_TOKEN_MAX_BYTES)) {
      continue
    }
    if (!BMXT_CAPABILITY_ALLOWLIST.has(token)) {
      continue
    }
    out.add(token)
  }
  return [...out].sort()
}

/**
 * EN: Build advert from optional wire fields (missing → legacy nulls).
 * JA: 任意ワイヤ欄から広告を構築（欠落は legacy null）。
 */
export function advertFromOptionalFields(input: {
  wireProtocol?: unknown
  productVersion?: unknown
  features?: unknown
  capabilities?: unknown
}): CompatAdvert {
  let wireProtocol: number | null = null
  if (typeof input.wireProtocol === "number" && Number.isInteger(input.wireProtocol)) {
    wireProtocol = input.wireProtocol
  }
  let productVersion: string | null = null
  if (typeof input.productVersion === "string") {
    const trimmed = input.productVersion.trim()
    if (trimmed.length > 0 && !exceedsUtf8Bytes(trimmed, COMPAT_TOKEN_MAX_BYTES)) {
      productVersion = trimmed
    }
  }
  const features = normalizePeerFeatures(input.features)
  const capabilities = normalizePeerCapabilities(input.capabilities)
  return { wireProtocol, productVersion, features, capabilities }
}

/**
 * EN: Evaluate peer advert against this build's wire + expected features.
 * JA: 本ビルドのワイヤ／期待機能に対して peer 広告を評価する。
 */
export function evaluateCompat(
  peer: CompatAdvert,
  options?: {
    localWireProtocol?: number
    expectedFeatures?: readonly string[]
  }
): CompatVerdict {
  const localWire = options?.localWireProtocol ?? BMXT_WIRE_PROTOCOL
  const expected = options?.expectedFeatures ?? BMXT_COMPAT_FEATURES

  const legacyPeer = peer.wireProtocol === null && peer.features === null
  const wireMismatch =
    peer.wireProtocol !== null && peer.wireProtocol !== localWire

  const missingFeatures: string[] = []
  if (peer.features !== null) {
    const peerSet = new Set(peer.features)
    for (const feature of expected) {
      if (!peerSet.has(feature)) {
        missingFeatures.push(feature)
      }
    }
  }

  const ok =
    !legacyPeer && !wireMismatch && missingFeatures.length === 0

  return {
    ok,
    continueConnection: true,
    wireMismatch,
    missingFeatures,
    legacyPeer,
    peerWireProtocol: peer.wireProtocol,
    peerProductVersion: peer.productVersion
  }
}

/** EN: Local advert this host should publish on hello / peer_announce. */
export function localCompatAdvert(productVersion: string): CompatAdvert {
  return {
    wireProtocol: BMXT_WIRE_PROTOCOL,
    productVersion: productVersion.trim().length > 0 ? productVersion.trim() : null,
    features: [...BMXT_COMPAT_FEATURES].sort()
  }
}
