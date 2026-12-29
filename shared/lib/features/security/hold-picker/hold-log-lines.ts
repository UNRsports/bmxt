/**
 * EN: The held requests as terminal log lines of the approval column (todo §38.Q). Pure: the
 *     column prints these above its dialogue, like the main prompt prints command output. Every
 *     sender-controlled string stays plain text (the frame renders React text only).
 * JA: 承認の列に出す保留中の要求を端末のログ行にする（todo §38.Q）。純粋関数。列は対話の上にこれを
 *     出す（メインのプロンプトがコマンドの出力を出すのと同じ）。送信元由来の文字列は素のテキストのまま。
 */

import type { SubPromptLogLine } from "../../side-picker/subprompt/subprompt-model.ts"
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import type { HeldRequestView } from "../hold/held-view.ts"

const BLANK: SubPromptLogLine = { text: "", tone: "normal" }

function secondsLeft(hold: HeldRequestView, nowMs: number): number {
  return Math.max(0, Math.ceil((hold.expiresAtMs - nowMs) / 1000))
}

export function holdRequestLine(hold: HeldRequestView, locale: UiLocale): string {
  if (hold.summary.opKind === null) {
    return tSecurity("security.hold.requestLineNoOp", locale, { type: hold.summary.requestType })
  }
  return tSecurity("security.hold.requestLine", locale, {
    type: hold.summary.requestType,
    op: hold.summary.opKind
  })
}

function senderKindOf(hold: HeldRequestView, locale: UiLocale): string {
  if (hold.senderKind === "browser") {
    return tSecurity("security.hold.senderKind.browser", locale)
  }
  return tSecurity("security.hold.senderKind.other", locale)
}

function rowTimeOf(hold: HeldRequestView, nowMs: number, locale: UiLocale): string {
  const seconds = String(secondsLeft(hold, nowMs))
  if (hold.paused) {
    return tSecurity("security.holdPicker.rowPaused", locale, { seconds })
  }
  return `${seconds}s`
}

function listLines(
  holds: readonly HeldRequestView[],
  hi: number,
  nowMs: number,
  locale: UiLocale
): SubPromptLogLine[] {
  const out: SubPromptLogLine[] = []
  holds.forEach((hold, index) => {
    const marker = index === hi ? "*" : " "
    const text =
      `${marker} ${String(index + 1)}. ${hold.senderLabel} [${senderKindOf(hold, locale)}]` +
      ` · ${holdRequestLine(hold, locale)} · ${rowTimeOf(hold, nowMs, locale)}`
    out.push({ text, tone: index === hi ? "head" : "muted" })
  })
  out.push(BLANK)
  return out
}

function grantNoteOf(hold: HeldRequestView, locale: UiLocale): string {
  if (hold.offersWindowGrant) {
    return tSecurity("security.hold.windowNote", locale)
  }
  if (hold.offersPromptSession === true) {
    return tSecurity("security.hold.sessionNote", locale)
  }
  return tSecurity("security.hold.oneShotNote", locale)
}

function detailLines(hold: HeldRequestView, nowMs: number, locale: UiLocale): SubPromptLogLine[] {
  const out: SubPromptLogLine[] = []
  const title = tSecurity("security.hold.title", locale, { sender: hold.senderLabel })
  out.push({ text: `${title} [${senderKindOf(hold, locale)}]`, tone: "head" })
  out.push({ text: holdRequestLine(hold, locale), tone: "normal" })
  for (const field of hold.summary.fields) {
    out.push({ text: `  ${field.path}  ${field.value}`, tone: "normal" })
  }
  if (hold.summary.hiddenFieldCount > 0) {
    out.push({
      text: tSecurity("security.hold.hiddenFields", locale, {
        count: String(hold.summary.hiddenFieldCount)
      }),
      tone: "normal"
    })
  }
  out.push({
    text:
      hold.reason === null
        ? tSecurity("security.hold.noReason", locale)
        : tSecurity("security.hold.reason", locale, { reason: hold.reason }),
    tone: "normal"
  })
  out.push({
    text: `${tSecurity("security.holdPicker.confirmCode", locale)} ${hold.confirmCode}`,
    tone: "code"
  })
  out.push({
    text: tSecurity(hold.paused ? "security.hold.pausedFor" : "security.hold.expiresIn", locale, {
      seconds: String(secondsLeft(hold, nowMs))
    }),
    tone: "muted"
  })
  out.push({
    text: grantNoteOf(hold, locale),
    tone: "muted"
  })
  out.push(BLANK)
  return out
}

/**
 * EN: The list (only when more than one request waits, `*` marks the highlighted one), then the
 *     highlighted request in full. `hi` must already be clamped to `holds`.
 * JA: 一覧（2 件以上のときだけ。`*` が選択中）と、選択中の要求の詳細。`hi` は範囲内に丸めてから渡す。
 */
export function holdRequestLogLines(
  holds: readonly HeldRequestView[],
  hi: number,
  nowMs: number,
  locale: UiLocale
): SubPromptLogLine[] {
  if (holds.length === 0) {
    return [{ text: tSecurity("security.holdPicker.empty", locale), tone: "muted" }]
  }
  const out: SubPromptLogLine[] = []
  if (holds.length > 1) {
    out.push(...listLines(holds, hi, nowMs, locale))
  }
  const current = holds[hi]
  if (current !== undefined) {
    out.push(...detailLines(current, nowMs, locale))
  }
  return out
}
