/**
 * EN: Display helpers for per-peer grants. `sync -allow` / `sync -deny` input is validated and
 *     applied by Rust (`bmxt_gate::ops::peer_grant_command`).
 * JA: 端末別の許可の表示ヘルパー。`sync -allow` / `sync -deny` の入力検証と変更は Rust
 *     （`bmxt_gate::ops::peer_grant_command`）。
 */

import type { PeerGrantFlags } from "../host/security-view.ts"

export type PeerGrantAction = "allow" | "deny"
export type PeerGrantKinds = "dom" | "capture" | "all"

/** EN: Compact `dom,capture` list for the `sync -members` row token (empty = none). */
export function peerGrantKindsToken(grant: PeerGrantFlags | undefined): string {
  if (grant === undefined) {
    return ""
  }
  const kinds: string[] = []
  if (grant.dom) {
    kinds.push("dom")
  }
  if (grant.capture) {
    kinds.push("capture")
  }
  return kinds.join(",")
}
