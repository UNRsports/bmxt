/**
 * EN: Every line written to the terminal logs of this window since it opened (todo §49), for
 *     `setting -log-export`. Unlike the displayed log it is never trimmed or cleared; it lives in
 *     window memory only and disappears with the window.
 * JA: この窓を開いてから端末ログに書かれた全行（todo §49、`setting -log-export` 用）。表示用のログと
 *     違って切り詰めも消去もしない。窓メモリにだけあり、窓を閉じると消える。
 */

export type ArchivedLogChunk = {
  sessionId: string
  lines: readonly string[]
}

const chunks: ArchivedLogChunk[] = []

export function archiveLogLines(sessionId: string, lines: readonly string[]): void {
  if (lines.length === 0) {
    return
  }
  chunks.push({ sessionId, lines: [...lines] })
}

export function readLogArchive(): readonly ArchivedLogChunk[] {
  return chunks.slice()
}
