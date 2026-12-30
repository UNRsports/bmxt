/**
 * EN: Which extension document this code runs in. Only the prompt page (`bmxt.html`) may own the
 *     Family WebRTC tunnels. Availability of `RTCPeerConnection` is not a valid test: the Firefox
 *     background page has it too, and a second tunnel with the same device id replaces the first.
 * JA: いま動いている拡張ドキュメントの種類。Family の WebRTC トンネルを持てるのはプロンプト頁
 *     （`bmxt.html`）だけ。`RTCPeerConnection` の有無では判定できない。Firefox は background 頁にも
 *     あり、同じ端末 ID の 2 本目のトンネルが 1 本目を置き換えてしまう。
 */

import {
  BMXT_UI_PAGE_PATHS,
  parseExtensionPageUrl
} from "../extension-url/extension-page-url.ts"

/**
 * EN: `outside` = not an extension document (unit tests in Node). There is a single realm there,
 *     so callers keep running in place.
 * JA: `outside` は拡張ドキュメント外（Node の単体テスト）。実行環境が 1 つなのでその場で動く。
 */
export type ExtensionRealm = "prompt" | "background" | "outside"

export function isPromptPageUrl(href: string): boolean {
  const parsed = parseExtensionPageUrl(href)
  return parsed !== null && parsed.pathname === BMXT_UI_PAGE_PATHS.shell
}

export function classifyExtensionRealm(href: string | undefined): ExtensionRealm {
  if (typeof href !== "string" || parseExtensionPageUrl(href) === null) {
    return "outside"
  }
  if (isPromptPageUrl(href)) {
    return "prompt"
  }
  return "background"
}

function currentRealm(): ExtensionRealm {
  const href = (globalThis as { location?: { href?: string } }).location?.href
  return classifyExtensionRealm(href)
}

export function isPromptRealm(): boolean {
  return currentRealm() === "prompt"
}

/** EN: True everywhere except a non-prompt extension document (service worker / background page). */
export function mayOwnPeerTunnels(): boolean {
  return currentRealm() !== "background"
}
