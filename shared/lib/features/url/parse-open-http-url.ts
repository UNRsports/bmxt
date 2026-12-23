/**
 * EN: C0 / DEL / C1 control characters. WHATWG URL parsing silently drops tab / newline
 *     (`http://ev\nil.com` → `http://evil.com`) and percent-encodes the rest, so reject them up front.
 * JA: C0 / DEL / C1 制御文字。WHATWG URL パーサはタブ・改行を黙って除去し
 *     （`http://ev\nil.com` → `http://evil.com`）、他は % エンコードするため、事前に拒否する。
 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/

export function containsUrlControlChar(text: string): boolean {
  return CONTROL_CHARS.test(text)
}

/** EN: Normalize/validate a URL for open/navigate effects — http(s) only, no control characters. */
export function parseOpenHttpUrl(urlStr: string): string | null {
  const trimmed = urlStr.trim()
  if (!trimmed) {
    return null
  }
  if (containsUrlControlChar(trimmed)) {
    return null
  }
  try {
    const u = new URL(trimmed)
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return null
    }
    return u.href
  } catch {
    return null
  }
}
