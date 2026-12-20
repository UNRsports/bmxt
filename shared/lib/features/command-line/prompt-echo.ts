/**
 * EN: Prompt sign in command echoes. Commands echo themselves as `> line`; while approval is active
 *     in this window, the log records them as `!!!> line` (the prompt shown when the line was entered).
 *     The sign is locale-independent, so stored logs have one form. The rewrite happens once, where
 *     lines enter the session log.
 * JA: コマンドの控え行の記号。各コマンドは `> 行` で控えを出し、この窓で承認が有効な間は、ログに入る時点で
 *     `!!!> 行` に置き換える（入力したときのプロンプトを残す）。記号は言語に依存せず、保存形式は 1 通り。
 */

/** EN: Prompt sign while approval is active (normal prompt is `>`). */
export const APPROVAL_PROMPT_SIGN = "!!!>"

const ECHO_PREFIX = "> "

/** EN: `> ` or `!!!> ` at the start of a log line; group 1 is the command. */
export const PROMPT_ECHO_LINE_RE = /^\s*(?:!!!)?>\s*(.+?)\s*$/

let approvalActive = false

/** EN: Set by the prompt window when approval starts or ends. */
export function setPromptEchoApproval(active: boolean): void {
  approvalActive = active
}

function rewriteEchoLine(line: string): string {
  if (!line.startsWith(ECHO_PREFIX)) {
    return line
  }
  return `!!!${line}`
}

/** EN: New lines appended to the log: every `> ` echo takes the current sign. */
export function applyPromptEchoSign(lines: readonly string[]): string[] {
  if (!approvalActive) {
    return [...lines]
  }
  return lines.map(rewriteEchoLine)
}

/** EN: A replaced log (`setLog`): only its first line is this command's echo. */
export function applyPromptEchoSignToFirst(lines: readonly string[]): string[] {
  if (!approvalActive || lines.length === 0) {
    return [...lines]
  }
  const out = [...lines]
  out[0] = rewriteEchoLine(out[0]!)
  return out
}
