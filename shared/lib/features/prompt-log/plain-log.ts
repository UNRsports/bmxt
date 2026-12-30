/**
 * EN: Turns stored terminal log lines into plain text for a file (todo §49): in-band markers are
 *     resolved, control characters removed, and invite / connection codes masked.
 * JA: 端末ログ行をファイル用の平文にする（todo §49）。装飾用の記号を戻し、制御文字を除き、
 *     招待と接続の符号を伏せる。
 */

import { decodeLogLine } from "../command-line/command-output.ts"
import { parseLogStatusSegments } from "../command-line/log-status-marker.ts"
import { PROMPT_ECHO_LINE_RE } from "../command-line/prompt-echo.ts"
import { parseTabRefLogSegments, type TabRefLogMeta } from "../command-line/tab-ref-log.ts"
import { INVITE_V2_PREFIX, LEGACY_INVITE_PREFIX } from "../sync/discovery/invite-codec.ts"
import { RTC_HANDSHAKE_PREFIX } from "../sync/handshake/common/rtc-handshake-codec.ts"
import type { ArchivedLogChunk } from "./log-archive.ts"

const MASK = "***"
const CODE_PREFIXES = [INVITE_V2_PREFIX, RTC_HANDSHAKE_PREFIX, LEGACY_INVITE_PREFIX]
const CODE_BODY_RE = /^[A-Za-z0-9_\-+/=.]+/
const WRAPPED_CODE_RE = /^[A-Za-z0-9_\-+/=.\s]+$/
/** EN: Keeps tab and newline; an escape byte must not reach a terminal that later shows the file. */
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

const PASSWORD_OPTIONS = new Set([
  "-status",
  "-set",
  "-unlock",
  "-lock",
  "-change",
  "-join",
  "-purge-legacy",
  "-reset",
  "-session",
  "help"
])
const PASSWORD_MINUTES = new Set(["5", "15"])
const PASSWORD_HEAD_RE = /(?:^|[;&|])\s*password\s+/gi
const SEPARATOR_RE = /[;&|]/

function plainTabRef(meta: TabRefLogMeta): string {
  const title = meta.title.trim() || "(no title)"
  const url = typeof meta.url === "string" ? meta.url.trim() : ""
  return url.length > 0 ? `${title} <${url}>` : title
}

function plainText(text: string): string {
  let out = ""
  for (const segment of parseTabRefLogSegments(text)) {
    out += segment.kind === "text" ? segment.text : plainTabRef(segment.meta)
  }
  return out
}

function maskCodes(line: string, prefix: string): string {
  let out = ""
  let rest = line
  for (;;) {
    const at = rest.indexOf(prefix)
    if (at < 0) {
      return out + rest
    }
    out += rest.slice(0, at + prefix.length)
    rest = rest.slice(at + prefix.length)
    const body = CODE_BODY_RE.exec(rest)?.[0] ?? ""
    if (body.length === 0 || rest.startsWith(MASK)) {
      continue
    }
    out += MASK
    // EN: A code broken up by spaces while pasting is still one code.
    rest = WRAPPED_CODE_RE.test(rest) ? "" : rest.slice(body.length)
  }
}

/** EN: What may be kept of the arguments after `password`, or null when all of them may. */
function keptPasswordArgs(args: string): string | null {
  const words = args.trim().split(/\s+/)
  const option = (words[0] ?? "").toLowerCase()
  if (option.length === 0) {
    return null
  }
  if (!PASSWORD_OPTIONS.has(option)) {
    return MASK
  }
  if (words.length === 1) {
    return null
  }
  if (option === "-session" && words.length === 2 && PASSWORD_MINUTES.has(words[1] ?? "")) {
    return null
  }
  return `${option} ${MASK}`
}

/** EN: `password` never takes the secret inline; if someone typed one anyway, keep it out. */
function maskPasswordArgs(line: string): string {
  const echo = PROMPT_ECHO_LINE_RE.exec(line)
  if (echo === null || echo[1] === undefined) {
    return line
  }
  const command = echo[1]
  for (const head of command.matchAll(PASSWORD_HEAD_RE)) {
    const argsStart = (head.index ?? 0) + head[0].length
    const args = command.slice(argsStart).split(SEPARATOR_RE)[0] ?? ""
    const kept = keptPasswordArgs(args)
    if (kept !== null) {
      const start = line.indexOf(command)
      return `${line.slice(0, start)}${command.slice(0, argsStart)}${kept}`
    }
  }
  return line
}

/** EN: `maskedAfter` lists error texts whose remainder may repeat a mistyped secret. */
export function toPlainLogLine(raw: string, maskedAfter: readonly string[] = []): string {
  const { text } = decodeLogLine(raw)
  let out = ""
  for (const segment of parseLogStatusSegments(text)) {
    if (segment.kind === "status") {
      out += segment.status === "ok" ? "OK" : "NG"
    } else {
      out += plainText(segment.text)
    }
  }
  out = maskPasswordArgs(out.replace(CONTROL_RE, ""))
  for (const lead of maskedAfter) {
    const at = lead.length > 0 ? out.indexOf(lead) : -1
    if (at >= 0) {
      out = `${out.slice(0, at + lead.length)}${MASK}`
    }
  }
  for (const prefix of CODE_PREFIXES) {
    out = maskCodes(out, prefix)
  }
  return out
}

/**
 * EN: The file body in the order lines were written. When several sessions wrote lines, each
 *     change of session gets a heading numbered in order of first appearance.
 */
export function buildLogExportText(
  chunks: readonly ArchivedLogChunk[],
  heading: (index: number) => string,
  maskedAfter: readonly string[] = []
): { text: string; count: number } {
  const numbers = new Map<string, number>()
  for (const chunk of chunks) {
    if (!numbers.has(chunk.sessionId)) {
      numbers.set(chunk.sessionId, numbers.size + 1)
    }
  }
  const out: string[] = []
  let count = 0
  let current: string | null = null
  for (const chunk of chunks) {
    if (numbers.size > 1 && chunk.sessionId !== current) {
      out.push(heading(numbers.get(chunk.sessionId) ?? 0))
      current = chunk.sessionId
    }
    for (const line of chunk.lines) {
      out.push(toPlainLogLine(line, maskedAfter))
      count += 1
    }
  }
  return { text: out.length === 0 ? "" : `${out.join("\n")}\n`, count }
}

function pad2(value: number): string {
  return String(value).padStart(2, "0")
}

export function logExportFilename(date: Date): string {
  const day = `${String(date.getFullYear())}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
  const time = `${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  return `bmxt-prompt-log-${day}-${time}.txt`
}
