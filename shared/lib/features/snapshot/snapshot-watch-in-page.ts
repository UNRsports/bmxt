import { clipUtf8, utf8ByteLength } from "../format/utf8-text.ts"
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
      fullTextBytes: utf8ByteLength(fullText),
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
