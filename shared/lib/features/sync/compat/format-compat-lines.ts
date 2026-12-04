/**
 * EN: Format compat verdict via machine tokens → expandSyncLogLines (prompt key SoT).
 * JA: 互換判定を機械トークン経由で expandSyncLogLines に渡す（prompt key SoT）。
 */

import type { UiLocale } from "../../setting/locale.ts"
import { expandSyncLogLines } from "../facade/expand-sync-log.ts"
import { BMXT_WIRE_PROTOCOL } from "./constants.ts"
import type { CompatVerdict } from "./types.ts"

/**
 * EN: Machine tokens for expandSyncLogToken (door connect / status paths).
 * JA: expandSyncLogToken 用の機械トークン（door 接続／status 経路）。
 */
export function compatVerdictToLogTokens(
  verdict: CompatVerdict,
  peerLabel: string,
  options?: { includeOk?: boolean }
): string[] {
  const label = peerLabel.trim().length > 0 ? peerLabel.trim() : "-"
  if (verdict.ok) {
    if (options?.includeOk === true) {
      return [
        `sync.compat.ok:${verdict.peerWireProtocol ?? BMXT_WIRE_PROTOCOL}|${verdict.peerProductVersion ?? "?"}|${label}`
      ]
    }
    return []
  }
  const tokens: string[] = []
  if (verdict.legacyPeer) {
    tokens.push(`sync.compat.warn.legacy:${label}`)
  }
  if (verdict.wireMismatch) {
    tokens.push(
      `sync.compat.warn.wire:${BMXT_WIRE_PROTOCOL}|${verdict.peerWireProtocol ?? "?"}|${label}`
    )
  }
  if (verdict.missingFeatures.length > 0) {
    tokens.push(
      `sync.compat.warn.features:${verdict.missingFeatures.join(",")}|${label}`
    )
  }
  if (
    !verdict.legacyPeer &&
    !verdict.wireMismatch &&
    verdict.missingFeatures.length === 0
  ) {
    tokens.push(`sync.compat.warn.generic:${label}`)
  }
  return tokens
}

/**
 * EN: Human-readable compat lines for a named peer (empty when ok and includeOk false).
 * JA: 名前付き peer 向け互換行（includeOk なしで ok のとき空）。
 */
export function formatCompatLines(
  verdict: CompatVerdict,
  locale: UiLocale,
  options?: {
    peerLabel?: string
    /** EN: When true, emit a short ok line; default false for door connect noise control. */
    includeOk?: boolean
  }
): string[] {
  const peerLabel = (options?.peerLabel ?? "").trim()
  const tokens = compatVerdictToLogTokens(verdict, peerLabel, {
    includeOk: options?.includeOk === true
  })
  return expandSyncLogLines(tokens, locale)
}
