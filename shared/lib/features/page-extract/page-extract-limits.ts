/**
 * EN: Absolute ceiling for page body extract via CS / executeScript (DoS / memory bound).
 *     All page-extract budgets count UTF-8 bytes.
 * JA: ページ本文抽出の絶対上限（DoS／メモリ境界）。ページ抽出の予算はすべて UTF-8 バイトで数える。
 */

/** EN: Hard cap in UTF-8 bytes for `innerText` extract (includes `search --unlimit`). */
export const ABSOLUTE_MAX_PAGE_EXTRACT_BYTES = 15_000_000

/**
 * EN: Normalize a UTF-8 byte budget for extract. Non-finite / negative → 0 (empty).
 *     `0` (unlimit) and oversized values are clamped to the absolute ceiling.
 * JA: 抽出用の UTF-8 バイト予算を正規化。非有限／負は 0。`0`（unlimit）と過大値は絶対上限へ。
 */
export function clampPageExtractMaxBytes(maxBytes: number): number {
  if (!Number.isFinite(maxBytes) || maxBytes < 0) {
    return 0
  }
  if (maxBytes === 0) {
    return ABSOLUTE_MAX_PAGE_EXTRACT_BYTES
  }
  const floored = Math.floor(maxBytes)
  if (floored <= 0) {
    return 0
  }
  return Math.min(floored, ABSOLUTE_MAX_PAGE_EXTRACT_BYTES)
}
