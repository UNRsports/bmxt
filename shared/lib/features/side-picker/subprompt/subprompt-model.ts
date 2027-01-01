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

/**
 * EN: Candidate menu cursor: `query` is what the user typed; `dismissed` hides the menu until Tab,
 *     a new question or a submit (same as the main prompt's candidate menu).
 */
export type SubPromptMenu = {
  query: string
  hi: number
  dismissed: boolean
}

export const SUBPROMPT_MENU_START: SubPromptMenu = { query: "", hi: 0, dismissed: false }

/**
 * EN: The hidden textarea already holds the typed line when a key arrives; React `line` may lag.
 *     `inputValue` is `null` when the textarea is not mounted.
 * JA: キーが届いた時点で、打った行は隠し textarea に入っている。React の `line` は遅れることがある。
 *     textarea が無いときは `inputValue` を `null` にする。
 */
export function liveSubPromptLine(inputValue: string | null, reactLine: string): string {
  if (inputValue === null) {
    return reactLine
  }
  return inputValue
}

/**
 * EN: Typing updates the textarea before React commits `line` and the menu query. Keys filter
 *     with the live line. A changed query resets the highlight to the first match, same as the
 *     line effect.
 * JA: 入力は React の `line` と候補の問い合わせより先に textarea へ入る。キーは今の行で絞る。
 *     問い合わせが変わったら、行の effect と同じく先頭の一致へ戻す。
 */
export function menuAlignedToLiveLine(menu: SubPromptMenu, liveLine: string): SubPromptMenu {
  if (menu.query === liveLine) {
    return menu
  }
  return { query: liveLine, hi: 0, dismissed: menu.dismissed }
}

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

/** EN: The menu is drawn: not dismissed and at least one candidate matches the typed text. */
export function menuMatches(
  candidates: readonly SubPromptCandidate[],
  menu: SubPromptMenu
): SubPromptCandidate[] {
  if (menu.dismissed) {
    return []
  }
  return matchCandidates(candidates, menu.query)
}

export type SubPromptMenuKey = "up" | "down" | "tab" | "shiftTab" | "enter" | "escape"

/**
 * EN: `menu` = new cursor only; `fill` = put the token on the line (menu closes); `submit` = send
 *     the line as typed; `pass` = the menu does not use this key.
 */
export type SubPromptMenuKeyResult =
  | { kind: "menu"; menu: SubPromptMenu }
  | { kind: "fill"; line: string; menu: SubPromptMenu }
  | { kind: "submit" }
  | { kind: "pass" }

/**
 * EN: Menu keys, following the main prompt's candidate menu. Open menu: ↓ / Tab next (wraps),
 *     ↑ previous (closes the menu on the first item), Shift+Tab previous (wraps), Esc closes,
 *     Enter puts the highlighted word on the line — or submits when the line already is that word.
 *     Closed menu: Tab opens it again; other keys pass. Never submits a word the user did not see.
 * JA: 候補メニューのキー（メインのプロンプトの候補メニューに合わせる）。開いているとき: ↓ / Tab で次
 *     （巡回）、↑ で前（先頭では閉じる）、Shift+Tab で前（巡回）、Esc で閉じる、Enter は選択中の語を
 *     行に入れる（行が既にその語なら送信）。閉じているとき: Tab で開き直す。ほかのキーは通す。
 */
export function menuKey(
  candidates: readonly SubPromptCandidate[],
  line: string,
  menu: SubPromptMenu,
  key: SubPromptMenuKey
): SubPromptMenuKeyResult {
  const matches = menuMatches(candidates, menu)
  if (matches.length === 0) {
    if (key !== "tab" && key !== "shiftTab") {
      return { kind: "pass" }
    }
    if (matchCandidates(candidates, line).length === 0) {
      return { kind: "menu", menu }
    }
    return { kind: "menu", menu: { query: line, hi: 0, dismissed: false } }
  }
  const count = matches.length
  const hi = clampMenuHi(menu.hi, count)
  if (key === "down" || key === "tab") {
    return { kind: "menu", menu: { ...menu, hi: (hi + 1) % count } }
  }
  if (key === "shiftTab") {
    return { kind: "menu", menu: { ...menu, hi: (hi - 1 + count) % count } }
  }
  if (key === "up") {
    if (hi === 0) {
      return { kind: "menu", menu: { ...menu, hi: 0, dismissed: true } }
    }
    return { kind: "menu", menu: { ...menu, hi: hi - 1 } }
  }
  if (key === "escape") {
    return { kind: "menu", menu: { ...menu, hi: 0, dismissed: true } }
  }
  const picked = matches[hi]
  if (picked === undefined) {
    return { kind: "pass" }
  }
  if (line.trim().toLowerCase() === picked.token.toLowerCase()) {
    return { kind: "submit" }
  }
  return {
    kind: "fill",
    line: picked.token,
    menu: { query: picked.token, hi: 0, dismissed: true }
  }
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
