/**
 * EN: Receiver-side replay rejection for sealed envelopes (remember `envelopeId` until expiry).
 *     Mirrors Rust `bmxt_family::ReplayGuard`. Record only after a successful unseal.
 * JA: sealed envelope の受信側再送拒否（期限まで `envelopeId` を記憶）。Rust の `ReplayGuard` と同等。
 *     復号に成功した後だけ記録すること。
 */

import type { SyncSealedEnvelope } from "../types.ts"

const MAX_REMEMBERED_IDS = 4096

export class EnvelopeReplayGuard {
  private readonly seen = new Map<string, number>()

  /** EN: True when recorded now; false when the id was already seen and is still valid. */
  checkAndRemember(envelope: SyncSealedEnvelope, nowMs: number = Date.now()): boolean {
    this.prune(nowMs)
    const id = typeof envelope.envelopeId === "string" ? envelope.envelopeId.trim() : ""
    if (id.length === 0) {
      return false
    }
    if (this.seen.has(id)) {
      return false
    }
    const expiresAt = Date.parse(envelope.expiresAt)
    if (!Number.isFinite(expiresAt)) {
      return false
    }
    if (this.seen.size >= MAX_REMEMBERED_IDS) {
      this.evictSoonestExpiring()
    }
    this.seen.set(id, expiresAt)
    return true
  }

  private prune(nowMs: number): void {
    for (const [id, expiresAt] of this.seen) {
      if (expiresAt <= nowMs) {
        this.seen.delete(id)
      }
    }
  }

  private evictSoonestExpiring(): void {
    let victimId: string | null = null
    let victimExpiry = Number.POSITIVE_INFINITY
    for (const [id, expiresAt] of this.seen) {
      if (expiresAt < victimExpiry) {
        victimExpiry = expiresAt
        victimId = id
      }
    }
    if (victimId !== null) {
      this.seen.delete(victimId)
    }
  }
}

/** EN: Shared guard for inbound handshake codes and door hellos in this JS realm. */
export const inboundEnvelopeReplayGuard = new EnvelopeReplayGuard()
