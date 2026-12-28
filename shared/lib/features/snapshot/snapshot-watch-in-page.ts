/**
 * EN: In-page measurement and full-text extract for snapshot watch.
 *     Imported by the content script. Keep DOM reads local to the page.
 * JA: snapshot watch のページ内計測と全文抽出。CS から import する。
 */

import { extractSnapshotRuleText } from "./snapshot-rule-extract.ts"
import type { SnapshotRuleSelection } from "./snapshot-rule-types.ts"

export type SnapshotWatchPageFacts = {
  probeOk: boolean
  fullText: string
  fullTextBytes: number
  scrollHeight: number
  clientHeight: number
  title: string
  url: string
  scrollTop: number
  ruleMissing?: boolean
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length
}

function clipUtf8(text: string, maxBytes: number): string {
  if (utf8Bytes(text) <= maxBytes) {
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
}

function bodyInnerText(maxBytes: number): string {
  return clipUtf8(document.body?.innerText ?? "", maxBytes)
}

function pageScrollTop(): number {
  const doc = document.scrollingElement
  if (doc instanceof HTMLElement) {
    return doc.scrollTop
  }
  return window.scrollY
}

export function bmxtSnapshotWatchProbeInPage(
  maxBytes: number,
  rule?: SnapshotRuleSelection
): SnapshotWatchPageFacts {
  try {
    const extracted = rule ? extractSnapshotRuleText(rule) : null
    const fullText = extracted ? clipUtf8(extracted.text, maxBytes) : bodyInnerText(maxBytes)
    const doc = document.documentElement
    return {
      probeOk: true,
      ruleMissing: extracted !== null && !extracted.found,
      fullText,
      fullTextBytes: utf8Bytes(fullText),
      scrollHeight: doc.scrollHeight,
      clientHeight: window.innerHeight,
      title: document.title ?? "",
      url: location.href,
      scrollTop: pageScrollTop()
    }
  } catch {
    return {
      probeOk: false,
      fullText: "",
      fullTextBytes: 0,
      scrollHeight: 0,
      clientHeight: 0,
      title: "",
      url: "",
      scrollTop: 0
    }
  }
}

export function bmxtSnapshotWatchExtractInPage(
  maxBytes: number,
  rule?: SnapshotRuleSelection
): {
  text: string
  facts: SnapshotWatchPageFacts
} {
  const facts = bmxtSnapshotWatchProbeInPage(maxBytes, rule)
  return { text: facts.fullText, facts }
}
