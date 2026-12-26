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

export type SnapshotWatchTextRun = {
  top: number
  left: number
  index: number
  text: string
}

/**
 * EN: Join mounted text runs in visual reading order.
 *     Virtualized scrollers can expose nodes whose DOM order jumps backward.
 * JA: 載っているテキスト片を、見た目の読み順でつなぐ。
 *     仮想化スクローラでは DOM 順が後ろへ戻ることがある。
 */
export function joinSnapshotWatchTextRuns(runs: readonly SnapshotWatchTextRun[]): string {
  const sorted = [...runs].sort((left, right) => {
    if (left.top !== right.top) {
      return left.top - right.top
    }
    if (left.left !== right.left) {
      return left.left - right.left
    }
    return left.index - right.index
  })
  const lines: string[] = []
  let current = ""
  let lastTop: number | null = null
  for (const run of sorted) {
    const text = run.text.replace(/\s+/g, " ").trim()
    if (text.length === 0) {
      continue
    }
    if (lastTop !== null && Math.abs(run.top - lastTop) > 8) {
      if (current.length > 0) {
        lines.push(current)
      }
      current = text
    } else if (current.length === 0) {
      current = text
    } else {
      current = `${current} ${text}`
    }
    lastTop = run.top
  }
  if (current.length > 0) {
    lines.push(current)
  }
  return lines.join("\n")
}
