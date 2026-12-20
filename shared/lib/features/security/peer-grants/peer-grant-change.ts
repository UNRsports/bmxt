/**
 * EN: Pure helpers for `sync -allow` / `sync -deny` (closed action / kinds vocabulary from Rust).
 * JA: `sync -allow` / `sync -deny` の純粋ヘルパー（Rust 由来の閉じた語彙）。
 */

import type { SecurityPeerGrant } from "../policy/policy-glue.ts"
import type { PeerGrantChange } from "./peer-grants-store.ts"

export type PeerGrantAction = "allow" | "deny"
export type PeerGrantKinds = "dom" | "capture" | "all"

export function parsePeerGrantAction(raw: string): PeerGrantAction | null {
  if (raw === "allow" || raw === "deny") {
    return raw
  }
  return null
}

export function parsePeerGrantKinds(raw: string): PeerGrantKinds | null {
  if (raw === "dom" || raw === "capture" || raw === "all") {
    return raw
  }
  return null
}

/** EN: Only the named kinds change; the other flag keeps its stored value. */
export function peerGrantChangeFor(action: PeerGrantAction, kinds: PeerGrantKinds): PeerGrantChange {
  const value = action === "allow"
  if (kinds === "dom") {
    return { dom: value }
  }
  if (kinds === "capture") {
    return { capture: value }
  }
  return { dom: value, capture: value }
}

/** EN: Compact `dom,capture` list for the `sync -members` row token (empty = none). */
export function peerGrantKindsToken(grant: SecurityPeerGrant | undefined): string {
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
