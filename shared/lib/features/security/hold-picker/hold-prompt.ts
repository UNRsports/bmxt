/**
 * EN: Approval picker prompt (todo §38.L), host side. What the typed line means, the next question,
 *     every message and whether to approve or deny are decided by Rust
 *     (`bmxt_gate::hold_prompt`). This module only builds the step input, checks the reply shape
 *     (fails closed: a malformed reply carries no action) and keeps the opaque state string.
 *     No chrome / WASM / i18n imports, so Node tests drive it with the real WASM step.
 * JA: 承認 picker のプロンプト（todo §38.L）のホスト側。入力の意味 · 次の問い · 文言 · 承認か拒否かは
 *     Rust が決める。ここは入力を組み立て、返答の形を確かめ（不正なら操作なし）、不透明な状態文字列を保つだけ。
 */

import { clipUtf8, exceedsUtf8Bytes, MAX_UTF8_CHAR_BYTES, toWellFormedText } from "../../format/utf8-text.ts"
import type { HeldRequestView } from "../hold/held-view.ts"
import { SECURITY_GRANT_DURATIONS, type SecurityGrantDuration } from "../policy/policy-glue.ts"
import { APPROVAL_SESSION_MINUTES, type ApprovalSessionMinutes } from "../vault/vault-session-minutes.ts"

/** EN: Longest prompt line in UTF-8 bytes; same as Rust `MAX_LINE_BYTES` (Rust refuses longer lines). */
export const HOLD_PROMPT_MAX_LINE_BYTES = 192

export type HoldPromptLine = { key: string; params: Readonly<Record<string, string>> }

export type HoldPromptAction =
  | { kind: "approve"; holdId: string; confirm: string; grant: SecurityGrantDuration | null }
  | { kind: "deny"; holdId: string }
  | { kind: "open_session"; holdId: string; minutes: ApprovalSessionMinutes }

export type HoldPromptReply = {
  state: string
  lines: HoldPromptLine[]
  /** EN: i18n key of the prompt label for the next input. */
  ask: string
  action: HoldPromptAction | null
  /** EN: The next input is a password (masked field, never echoed or kept in history). */
  secret: boolean
  /** EN: Dialogue on this request started (stop its clock). */
  engage: string | null
  /** EN: Dialogue on this request ended (restart its clock, after the action). */
  release: string | null
}

/**
 * EN: `secret` carries no text: the password stays with the host and is used only for the
 *     `open_session` action Rust returns for it.
 */
export type HoldPromptEvent =
  | { kind: "line"; text: string }
  | { kind: "cancel" }
  | { kind: "secret" }
  | { kind: "result"; action: "approve" | "deny"; accepted: boolean }
  | { kind: "result"; action: "session"; accepted: boolean; error: string | null }

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function decodeLine(raw: unknown): HoldPromptLine | null {
  if (!isObject(raw) || typeof raw.key !== "string") {
    return null
  }
  const params: Record<string, string> = {}
  if (raw.params !== undefined) {
    if (!isObject(raw.params)) {
      return null
    }
    for (const [name, value] of Object.entries(raw.params)) {
      if (typeof value !== "string") {
        return null
      }
      params[name] = value
    }
  }
  return { key: raw.key, params }
}

function decodeGrant(raw: unknown): SecurityGrantDuration | null | undefined {
  if (raw === null || raw === undefined) {
    return null
  }
  for (const duration of SECURITY_GRANT_DURATIONS) {
    if (raw === duration) {
      return duration
    }
  }
  return undefined
}

function decodeMinutes(raw: unknown): ApprovalSessionMinutes | undefined {
  for (const minutes of APPROVAL_SESSION_MINUTES) {
    if (raw === minutes) {
      return minutes
    }
  }
  return undefined
}

function decodeHoldIdOrNull(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) {
    return null
  }
  if (typeof raw === "string") {
    return raw
  }
  return undefined
}

function decodeAction(raw: unknown): HoldPromptAction | null | undefined {
  if (raw === null || raw === undefined) {
    return null
  }
  if (!isObject(raw) || typeof raw.holdId !== "string") {
    return undefined
  }
  if (raw.kind === "deny") {
    return { kind: "deny", holdId: raw.holdId }
  }
  if (raw.kind === "approve" && typeof raw.confirm === "string") {
    const grant = decodeGrant(raw.grant)
    if (grant === undefined) {
      return undefined
    }
    return { kind: "approve", holdId: raw.holdId, confirm: raw.confirm, grant }
  }
  if (raw.kind === "open_session") {
    const minutes = decodeMinutes(raw.minutes)
    if (minutes === undefined) {
      return undefined
    }
    return { kind: "open_session", holdId: raw.holdId, minutes }
  }
  return undefined
}

/** EN: `null` for any reply that is not exactly the documented shape. */
export function decodeHoldPromptReply(raw: string): HoldPromptReply | null {
  let reply: unknown
  try {
    reply = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isObject(reply) || reply.ok !== true || typeof reply.state !== "string" || !isObject(reply.turn)) {
    return null
  }
  const turn = reply.turn
  if (!Array.isArray(turn.lines) || typeof turn.ask !== "string") {
    return null
  }
  const lines: HoldPromptLine[] = []
  for (const item of turn.lines) {
    const line = decodeLine(item)
    if (line === null) {
      return null
    }
    lines.push(line)
  }
  const action = decodeAction(turn.action)
  if (action === undefined) {
    return null
  }
  if (typeof turn.secret !== "boolean") {
    return null
  }
  const engage = decodeHoldIdOrNull(turn.engage)
  const release = decodeHoldIdOrNull(turn.release)
  if (engage === undefined || release === undefined) {
    return null
  }
  return {
    state: reply.state,
    lines,
    ask: turn.ask,
    action,
    secret: turn.secret,
    engage,
    release
  }
}

/** EN: One candidate-menu word for the current step; `help` is an i18n key. */
export type HoldPromptCandidate = { token: string; help: string }

/** EN: Longest candidate token accepted from Rust (its words are short and ASCII). */
const CANDIDATE_TOKEN_MAX_BYTES = 16
const CANDIDATE_TOKEN_RE = /^[a-z0-9_]+$/
/** EN: More candidates than any step offers means the reply is not Rust's. */
const CANDIDATES_MAX = 8

/** EN: Candidate menu from Rust; any malformed reply gives no candidates (fails closed). */
export function decodeHoldPromptCandidates(raw: string): HoldPromptCandidate[] {
  let reply: unknown
  try {
    reply = JSON.parse(raw)
  } catch {
    return []
  }
  if (!isObject(reply) || reply.ok !== true || !Array.isArray(reply.candidates)) {
    return []
  }
  if (reply.candidates.length > CANDIDATES_MAX) {
    return []
  }
  const out: HoldPromptCandidate[] = []
  for (const item of reply.candidates) {
    if (!isObject(item) || typeof item.token !== "string" || typeof item.help !== "string") {
      return []
    }
    if (item.token.length === 0 || exceedsUtf8Bytes(item.token, CANDIDATE_TOKEN_MAX_BYTES)) {
      return []
    }
    if (!CANDIDATE_TOKEN_RE.test(item.token)) {
      return []
    }
    out.push({ token: item.token, help: item.help })
  }
  return out
}

/** EN: Step context: the held requests as published by the gate, the highlight and approval end. */
export function holdPromptContextJson(
  holds: readonly HeldRequestView[],
  selectedHoldId: string | null,
  approvalExpiresAtMs: number | null
): string {
  return JSON.stringify({
    holds: holds.map((hold) => ({
      holdId: hold.holdId,
      confirmCode: hold.confirmCode,
      offersWindowGrant: hold.offersWindowGrant,
      offersPromptSession: hold.offersPromptSession === true,
      createdAtMs: hold.createdAtMs
    })),
    selectedHoldId,
    approvalExpiresAtMs
  })
}

export function holdPromptEventJson(event: HoldPromptEvent): string {
  if (event.kind === "line") {
    // EN: Clipping drops at most MAX_UTF8_CHAR_BYTES - 1 bytes, so an over-long line stays over
    //     the limit after the cut and Rust still refuses it instead of reading a shortened line.
    // JA: 切り詰めで落ちるのは最大 MAX_UTF8_CHAR_BYTES - 1 バイトなので、長すぎる行は切った後も
    //     上限を超えたままで、Rust は短くなった行を読まずに拒否する。
    const wellFormed = toWellFormedText(event.text)
    const text = clipUtf8(wellFormed, HOLD_PROMPT_MAX_LINE_BYTES + MAX_UTF8_CHAR_BYTES)
    return JSON.stringify({ kind: "line", text })
  }
  return JSON.stringify(event)
}
