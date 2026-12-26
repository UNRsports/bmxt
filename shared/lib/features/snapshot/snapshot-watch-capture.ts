/**
 * EN: Choose the fullest mounted text for a watch scan.
 *     Viewport text is only a fallback when the scroller/document innerText is empty.
 * JA: ウォッチ走査で、いま DOM に載っている最も広いテキストを選ぶ。
 *     スクローラ／文書の innerText が空のときだけ viewport テキストへ落とす。
 */

export function snapshotWatchMountedCaptureText(facts: {
  fullText: string
  viewportText: string
}): string {
  if (facts.fullText.trim().length > 0) {
    return facts.fullText
  }
  return facts.viewportText
}
