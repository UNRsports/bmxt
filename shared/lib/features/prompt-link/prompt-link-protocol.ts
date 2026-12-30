/**
 * EN: Envelope of the long-lived port between the prompt page and the background. The port itself
 *     tells the background that a prompt is open; requests carry CLI work to the prompt page,
 *     which owns the only tunnel.
 * JA: プロンプト頁と background を結ぶ常設ポートの外枠。ポートがつながっていること自体が
 *     プロンプトの稼働を表し、CLI を使う処理はトンネルを持つ唯一の場所であるプロンプト頁へ依頼する。
 */

export const PROMPT_LINK_PORT_NAME = "bmxt-prompt-link"

/** EN: Longest wait for one relayed request without progress (door connect + 60 s idle). */
export const PROMPT_LINK_REQUEST_TIMEOUT_MS = 120_000

/** EN: How often the prompt reports that a long request is still moving. */
export const PROMPT_LINK_PROGRESS_MS = 10_000

const MAX_REQUEST_ID_LENGTH = 32

export type PromptLinkEnvelope = {
  id: string
  body: unknown
  /** EN: `progress` extends the wait; `cancel` stops a scope in the background. */
  signal?: "progress" | "cancel"
}

export function parsePromptLinkEnvelope(raw: unknown): PromptLinkEnvelope | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const { id, body, signal } = raw as { id?: unknown; body?: unknown; signal?: unknown }
  if (typeof id !== "string" || id.length === 0 || id.length > MAX_REQUEST_ID_LENGTH) {
    return null
  }
  if (!/^[0-9]+$/.test(id)) {
    return null
  }
  if (signal === undefined) {
    return { id, body }
  }
  if (signal === "progress" || signal === "cancel") {
    return { id, body, signal }
  }
  return null
}
