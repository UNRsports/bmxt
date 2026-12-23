/**
 * EN: Family invite tokens (todo §36). Only `bmxt-inv2.` (password-sealed, generation in the
 *     header) is accepted; the legacy `bmxt1.` (plain seed) is recognised only to explain the
 *     refusal. Opening / sealing runs in the WASM vault (`security/vault/vault-wasm.ts`).
 * JA: Family 招待トークン（todo §36）。受け付けるのは `bmxt-inv2.`（パスワードで封印 · ヘッダに世代）
 *     のみ。旧 `bmxt1.`（鍵が平文）は拒否の案内のためだけに判別する。封印と開封は WASM の金庫で行う。
 */

import { exceedsUtf8Bytes, utf8ByteLength } from "../../format/utf8-text.ts"
export const INVITE_V2_PREFIX = "bmxt-inv2."
export const LEGACY_INVITE_PREFIX = "bmxt1."
export const MIN_INVITE_BYTES = 16
export const MAX_INVITE_BYTES = 8_192

const INVITE_BODY_RE = /^[A-Za-z0-9_-]+$/

export type InviteTokenScan =
  | { kind: "v2"; code: string }
  | { kind: "legacy" }
  | { kind: "invalid" }

/** EN: Strip whitespace so terminal-wrapped paste still parses. */
export function compactInviteToken(raw: string): string {
  return raw.replace(/\s+/g, "")
}

/**
 * EN: Find an invite in a bare token or a pasted CLI line (`sync -pair …`, log echo).
 * JA: 素のトークンや貼り付けた CLI 行（`sync -pair …` · ログのエコー）から招待を取り出す。
 */
export function scanInviteToken(raw: string): InviteTokenScan {
  if (typeof raw !== "string") {
    return { kind: "invalid" }
  }
  const compact = compactInviteToken(raw)
  const at = compact.indexOf(INVITE_V2_PREFIX)
  if (at >= 0) {
    const code = compact.slice(at)
    const body = code.slice(INVITE_V2_PREFIX.length)
    if (utf8ByteLength(code) < MIN_INVITE_BYTES || exceedsUtf8Bytes(code, MAX_INVITE_BYTES) || !INVITE_BODY_RE.test(body)) {
      return { kind: "invalid" }
    }
    return { kind: "v2", code }
  }
  if (compact.includes(LEGACY_INVITE_PREFIX)) {
    return { kind: "legacy" }
  }
  return { kind: "invalid" }
}
