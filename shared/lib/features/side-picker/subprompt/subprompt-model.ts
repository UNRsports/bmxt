/**
 * EN: Sub-prompt frame model (todo §38.P): pure helpers for the candidate menu and the caret.
 *     No React / chrome / WASM imports, so Node tests drive it directly. The frame knows nothing
 *     about any command; the adapter supplies the candidates for the current step.
 * JA: サブプロンプト枠のモデル（todo §38.P）。候補メニューとキャレットの純粋関数。React · chrome ·
 *     WASM を読み込まない。枠はコマンドを知らず、候補はアダプタが段ごとに渡す。
 */

/** EN: A word the adapter accepts at the current step; `help` is already localized text. */
export type SubPromptCandidate = {
  token: string
  help: string
}

/** EN: Tone of one log line (CSS only; the text is always plain React text). */
export type SubPromptLogTone = "normal" | "intro" | "echo" | "head" | "code" | "muted"

export type SubPromptLogLine = {
  text: string
  tone: SubPromptLogTone
}

/** EN: Candidate menu cursor: `query` is what the user typed; Tab fills the line, not the query. */
export type SubPromptMenu = {
  query: string
  hi: number
}

export const SUBPROMPT_MENU_START: SubPromptMenu = { query: "", hi: 0 }

/** EN: Candidates whose token starts with the typed query (ASCII case-insensitive). */
export function matchCandidates(
  candidates: readonly SubPromptCandidate[],
  query: string
): SubPromptCandidate[] {
  const typed = query.trimStart().toLowerCase()
  const out: SubPromptCandidate[] = []
  for (const candidate of candidates) {
    if (candidate.token.toLowerCase().startsWith(typed)) {
      out.push(candidate)
    }
  }
  return out
}

/** EN: Highlight kept inside the match list (0 when the list is empty). */
export function clampMenuHi(hi: number, count: number): number {
  if (count <= 0) {
    return 0
  }
  if (hi < 0) {
    return 0
  }
  if (hi >= count) {
    return count - 1
  }
  return hi
}

export type SubPromptTabResult = {
  line: string
  menu: SubPromptMenu
}

/**
 * EN: Tab / Shift+Tab. The first press fills the line with the highlighted match; further presses
 *     cycle through the matches of the same query. `null` when nothing matches. Never submits.
 * JA: Tab / Shift+Tab。最初は選択中の候補で行を埋め、続けて押すと同じ入力の候補を巡回する。
 *     一致がなければ `null`。送信はしない。
 */
export function tabCandidate(
  candidates: readonly SubPromptCandidate[],
  line: string,
  menu: SubPromptMenu,
  direction: "forward" | "backward"
): SubPromptTabResult | null {
  const matches = matchCandidates(candidates, menu.query)
  if (matches.length === 0) {
    return null
  }
  let hi = clampMenuHi(menu.hi, matches.length)
  const current = matches[hi]
  if (current !== undefined && current.token === line) {
    const step = direction === "forward" ? 1 : matches.length - 1
    hi = (hi + step) % matches.length
  }
  const chosen = matches[hi]
  if (chosen === undefined) {
    return null
  }
  return { line: chosen.token, menu: { query: menu.query, hi } }
}

export type CaretSegments = {
  before: string
  at: string
  after: string
  atEnd: boolean
}

/** EN: Split the line around the caret (UTF-16 index from the textarea, clamped). */
export function caretSegments(line: string, caret: number): CaretSegments {
  const pos = Math.max(0, Math.min(caret, line.length))
  if (pos >= line.length) {
    return { before: line, at: " ", after: "", atEnd: true }
  }
  const code = line.charCodeAt(pos)
  const isHighSurrogate = code >= 0xd800 && code <= 0xdbff && pos + 1 < line.length
  const width = isHighSurrogate ? 2 : 1
  return {
    before: line.slice(0, pos),
    at: line.slice(pos, pos + width),
    after: line.slice(pos + width),
    atEnd: false
  }
}
