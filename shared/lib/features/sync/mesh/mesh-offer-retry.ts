/**
 * EN: Directed-offer retry budget for auto-mesh remesh hardening.
 * JA: auto-mesh remesh 堅牢化向け directed offer 再試行予算。
 */

export const MESH_OFFER_MAX_ATTEMPTS = 3
export const MESH_OFFER_RETRY_MS = 5_000

/**
 * EN: True when another directed offer may be scheduled after a failure.
 * JA: 失敗後にもう一度 directed offer をスケジュールしてよいとき真。
 */
export function shouldScheduleOfferRetry(attemptsSoFar: number): boolean {
  return attemptsSoFar < MESH_OFFER_MAX_ATTEMPTS
}
