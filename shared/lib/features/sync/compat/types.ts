/**
 * EN: Compat advertisement and verdict shapes (§29).
 * JA: 互換広告と判定結果の形（§29）。
 */

export type CompatAdvert = {
  /** EN: null when peer omitted the field (legacy). */
  wireProtocol: number | null
  /** EN: Product semver for diagnostics only (not used in pass/fail). */
  productVersion: string | null
  /** EN: null when peer omitted features (legacy); else filtered allowlisted tokens. */
  features: string[] | null
  /**
   * EN: Runtime capabilities (BMXT-WIRE/2 feature `capabilities`); unlike features they may
   *     change during a session (e.g. `sync -remote-nav --off`). Absent / null = unknown.
   */
  capabilities?: string[] | null
}

export type CompatVerdict = {
  /** EN: True when wire matches and no expected features are missing. */
  ok: boolean
  /** EN: Always true under warn-only policy — connection must continue. */
  continueConnection: true
  wireMismatch: boolean
  /** EN: Expected features absent from peer advert (empty when legacy/unknown). */
  missingFeatures: string[]
  /** EN: Peer omitted wireProtocol and/or features entirely. */
  legacyPeer: boolean
  peerWireProtocol: number | null
  peerProductVersion: string | null
}
