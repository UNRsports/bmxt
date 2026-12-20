/**
 * EN: Parsing helpers for prompt dialogue answers (todo §37). Pure.
 * JA: プロンプト対話の回答の解析（todo §37）。純粋関数。
 */

import type { DialogueChoice, DialogueInput } from "./dialogue-types.ts"

/** EN: Longest text answer accepted (handshake codes are the longest, see `MAX_RTC_CODE_LEN`). */
export const DIALOGUE_TEXT_MAX_CHARS = 48_000

const BACK_WORDS: ReadonlySet<string> = new Set(["b", "back", "戻る", "もどる"])
const CANCEL_WORDS: ReadonlySet<string> = new Set([
  "q",
  "quit",
  "cancel",
  "abort",
  "キャンセル",
  "中止"
])

function normalize(raw: string): string {
  return raw.trim().toLowerCase()
}

/**
 * EN: Map a typed line to a dialogue input. Back is only honoured when the step allows it.
 * JA: 入力行を対話の入力に変換する。「戻る」はその手順で戻れるときだけ受け付ける。
 */
export function classifyDialogueText(raw: string, canGoBack: boolean): DialogueInput {
  const n = normalize(raw)
  if (CANCEL_WORDS.has(n)) {
    return { kind: "cancel" }
  }
  if (canGoBack && BACK_WORDS.has(n)) {
    return { kind: "back" }
  }
  return { kind: "answer", value: raw.trim() }
}

/**
 * EN: Match an answer against choices by key or label (case-insensitive). Null when none match.
 * JA: 回答を選択肢の key または label（大文字小文字を区別しない）と照合する。無ければ null。
 */
export function matchDialogueChoice(raw: string, choices: readonly DialogueChoice[]): string | null {
  const n = normalize(raw)
  if (n.length === 0) {
    return null
  }
  for (const choice of choices) {
    if (normalize(choice.key) === n || normalize(choice.label) === n) {
      return choice.key
    }
  }
  return null
}

/**
 * EN: Log-safe summary of a long code: the prefix up to the first dot plus its length.
 * JA: 長いコードのログ用の要約。最初のドットまでの接頭辞と文字数。
 */
export function summarizeDialogueCode(raw: string): { prefix: string; length: number } {
  const compact = raw.replace(/\s+/g, "")
  const dot = compact.indexOf(".")
  const head = dot > 0 && dot <= 16 ? compact.slice(0, dot + 1) : ""
  const safeHead = /^[A-Za-z0-9-]+\.$/.test(head) ? head : ""
  return { prefix: safeHead, length: compact.length }
}

/** EN: True when the text exceeds the accepted length. */
export function isDialogueTextTooLong(raw: string): boolean {
  return raw.length > DIALOGUE_TEXT_MAX_CHARS
}

/** EN: Longest peer-supplied display name shown in a dialogue line. */
export const DIALOGUE_NAME_MAX_CHARS = 64

/**
 * EN: Strip control characters (C0, DEL, C1) and cap the length of a peer-supplied display name.
 * JA: 相手由来の表示名から制御文字（C0 · DEL · C1）を除き、長さを制限する。
 */
export function sanitizeDialogueName(raw: string): string {
  let out = ""
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code < 0xa0)) {
      continue
    }
    out += ch
  }
  return out.slice(0, DIALOGUE_NAME_MAX_CHARS)
}
