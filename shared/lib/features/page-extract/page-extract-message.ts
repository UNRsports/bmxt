/**
 * EN: Content-script channel to read `document.body.innerText` without SW `executeScript` host grants.
 * JA: SW の host 権限なしで innerText を取るための CS メッセージ。
 */

export const PAGE_EXTRACT_CHANNEL = "bmxt-page-extract" as const

export type PageExtractRequest = {
  channel: typeof PAGE_EXTRACT_CHANNEL
  /** EN: UTF-8 byte budget for the body text. JA: 本文の UTF-8 バイト予算。 */
  maxBytes: number
  /**
   * EN: When true, return the innerText size in UTF-8 bytes only (number).
   * JA: true のとき innerText の UTF-8 バイト数のみ返す。
   */
  lengthOnly?: boolean
  /**
   * EN: When true, collect needle matches in-page (returns match payload, not plain text).
   * JA: true のときページ内で needle マッチを集め、テキストではなくマッチ配列を返す。
   */
  collectMatches?: boolean
  /** EN: Search needle for `collectMatches`. JA: `collectMatches` 用の検索語。 */
  needle?: string
  /** EN: Max matches for `collectMatches`. JA: `collectMatches` の上限件数。 */
  maxMatches?: number
}

/**
 * EN: Runs via content script or `executeScript({ func })` — no imports (Chrome serializes the function).
 *     Returns the longest prefix of `innerText` within `maxBytes` UTF-8 bytes, cut only between
 *     whole code points. Callers must pass a positive finite cap from `clampPageExtractMaxBytes`.
 * JA: CS / executeScript 用。import 禁止。innerText の先頭を UTF-8 で `maxBytes` バイト以内に、
 *     文字の境目でだけ切って返す。呼び出し側で clamp 済みの正の上限を渡すこと。
 */
export function bmxtExtractPageInnerTextInPage(maxBytes: number): string {
  try {
    const text = document.body?.innerText ?? ""
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
      return ""
    }
    // EN: Each UTF-16 unit is at most 3 bytes, so short texts need no walk.
    // JA: UTF-16 の 1 単位は最大 3 バイトなので、短い文字列は走査不要。
    if (text.length * 3 <= maxBytes) {
      return text
    }
    let bytes = 0
    let index = 0
    while (index < text.length) {
      const code = text.charCodeAt(index)
      let unitBytes = 3
      let units = 1
      if (code < 0x80) {
        unitBytes = 1
      } else if (code < 0x800) {
        unitBytes = 2
      } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        const next = text.charCodeAt(index + 1)
        if (next >= 0xdc00 && next <= 0xdfff) {
          unitBytes = 4
          units = 2
        }
      }
      if (bytes + unitBytes > maxBytes) {
        break
      }
      bytes += unitBytes
      index += units
    }
    return text.slice(0, index)
  } catch {
    return ""
  }
}

/** EN: In-page innerText size in UTF-8 bytes without transferring body text to the extension. */
export function bmxtProbePageInnerTextLengthInPage(): number {
  try {
    const text = document.body?.innerText ?? ""
    let bytes = 0
    let index = 0
    while (index < text.length) {
      const code = text.charCodeAt(index)
      if (code < 0x80) {
        bytes += 1
        index += 1
        continue
      }
      if (code < 0x800) {
        bytes += 2
        index += 1
        continue
      }
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        const next = text.charCodeAt(index + 1)
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4
          index += 2
          continue
        }
      }
      bytes += 3
      index += 1
    }
    return bytes
  } catch {
    return 0
  }
}

export function isPageExtractRequest(raw: unknown): raw is PageExtractRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as PageExtractRequest
  if (o.channel !== PAGE_EXTRACT_CHANNEL || typeof o.maxBytes !== "number") {
    return false
  }
  if (!Number.isFinite(o.maxBytes)) {
    return false
  }
  if (o.lengthOnly !== undefined && typeof o.lengthOnly !== "boolean") {
    return false
  }
  if (o.collectMatches !== undefined && typeof o.collectMatches !== "boolean") {
    return false
  }
  if (o.needle !== undefined && typeof o.needle !== "string") {
    return false
  }
  if (o.maxMatches !== undefined && typeof o.maxMatches !== "number") {
    return false
  }
  return true
}
