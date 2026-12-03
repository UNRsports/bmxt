/**
 * EN: Format compat verdict into bilingual status / log lines.
 * JA: 互換判定を二言語の status / ログ行へ整形する。
 */

import { tCmd } from "../../setting/i18n/ns/cmd.ts"
import type { UiLocale } from "../../setting/locale.ts"
import { BMXT_WIRE_PROTOCOL } from "./constants.ts"
import type { CompatVerdict } from "./types.ts"

/**
 * EN: Human-readable compat lines for a named peer (empty when ok and quietOk false).
 * JA: 名前付き peer 向け互換行（quietOk かつ ok のとき空）。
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
  const includeOk = options?.includeOk === true
  const lines: string[] = []

  if (verdict.ok) {
    if (includeOk) {
      lines.push(
        tCmd("cmd.sync.compat.ok", locale, {
          wire: String(verdict.peerWireProtocol ?? BMXT_WIRE_PROTOCOL),
          version: verdict.peerProductVersion ?? "?",
          peer: peerLabel.length > 0 ? peerLabel : "-"
        })
      )
    }
    return lines
  }

  if (verdict.legacyPeer) {
    lines.push(
      tCmd("cmd.sync.compat.warn.legacy", locale, {
        peer: peerLabel.length > 0 ? peerLabel : "-"
      })
    )
  }

  if (verdict.wireMismatch) {
    lines.push(
      tCmd("cmd.sync.compat.warn.wire", locale, {
        local: String(BMXT_WIRE_PROTOCOL),
        peerWire: String(verdict.peerWireProtocol ?? "?"),
        peer: peerLabel.length > 0 ? peerLabel : "-"
      })
    )
  }

  if (verdict.missingFeatures.length > 0) {
    lines.push(
      tCmd("cmd.sync.compat.warn.features", locale, {
        features: verdict.missingFeatures.join(", "),
        peer: peerLabel.length > 0 ? peerLabel : "-"
      })
    )
  }

  if (
    !verdict.legacyPeer &&
    !verdict.wireMismatch &&
    verdict.missingFeatures.length === 0
  ) {
    // EN: Unexpected non-ok shape — still surface a generic warn.
    lines.push(
      tCmd("cmd.sync.compat.warn.generic", locale, {
        peer: peerLabel.length > 0 ? peerLabel : "-"
      })
    )
  }

  return lines
}

/**
 * EN: Machine tokens for expandSyncLogToken (door connect path).
 * JA: expandSyncLogToken 用の機械トークン（door 接続経路）。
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
  return tokens
}
