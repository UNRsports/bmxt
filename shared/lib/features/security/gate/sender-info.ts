/**
 * EN: Conservative sender classification. Only a roster entry naming a known browser counts as
 *     `browser`; everything else (CLI peers, unknown members) gets one-shot approvals only.
 *     The roster is self-declared, so this only widens convenience, never the mutate gate.
 * JA: 送信元の保守的な分類。名簿で既知のブラウザと記録された端末だけ `browser`。
 *     それ以外（CLI · 不明）は一回ごとの承認のみ。名簿は自己申告のため利便性の差にとどめる。
 */

import { loadLocalRoster } from "../../sync/adapters/local-roster-store.ts"
import type { SecuritySenderKind } from "../policy/policy-glue.ts"

export type SenderInfo = { kind: SecuritySenderKind; label: string }

const BROWSER_KINDS: ReadonlySet<string> = new Set(["chrome", "brave", "firefox"])
const LABEL_MAX_CHARS = 64

function stripControls(text: string): string {
  let out = ""
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    const isControl = code < 0x20 || (code >= 0x7f && code <= 0x9f)
    const isBidi = (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
    if (!isControl && !isBidi) {
      out += ch
    }
  }
  return out
}

export function senderLabelOf(displayName: string | null, deviceId: string): string {
  const name = displayName === null ? "" : stripControls(displayName).trim().slice(0, LABEL_MAX_CHARS)
  const shortId = stripControls(deviceId).slice(0, 12)
  if (name.length === 0) {
    return shortId
  }
  return `${name} (${shortId})`
}

export async function resolveSenderInfo(deviceId: string): Promise<SenderInfo> {
  let kind: SecuritySenderKind = "unknown"
  let displayName: string | null = null
  try {
    const roster = await loadLocalRoster()
    const member = roster?.members.find((m) => m.deviceId === deviceId)
    if (member !== undefined) {
      displayName = member.displayName
      if (BROWSER_KINDS.has(member.browser)) {
        kind = "browser"
      }
    }
  } catch {
    kind = "unknown"
  }
  return { kind, label: senderLabelOf(displayName, deviceId) }
}
