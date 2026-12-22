/**
 * EN: Port protocol between the `/setup` content script and the background (todo §33).
 * JA: `/setup` コンテンツスクリプトと background 間のポート規約（todo §33）。
 */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { LOCALHOST_DOOR_ORIGINS } from "../sync/handshake/localhost/door-constants.ts"
import type { SetupPageError, SetupPageState } from "./setup-claim-flow.ts"

export const CLI_SETUP_PORT_NAME = "bmxt-cli-setup-v1"
export const CLI_SETUP_PAGE_PATH = "/setup"

export type SetupPortRequest = { type: "claim"; claimToken: string } | { type: "open_prompt" }

export type { SetupPageError, SetupPageState }

const PAGE_ERRORS: readonly SetupPageError[] = [
  "unavailable",
  "expired",
  "forbidden",
  "conflict",
  "rejected",
  "network",
  "join_failed",
  "invalid",
  "busy",
  "vault_locked",
  "key_generation"
]

export function parseSetupPortRequest(raw: unknown): SetupPortRequest | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const record = raw as Record<string, unknown>
  if (record.type === "claim") {
    if (typeof record.claimToken !== "string" || exceedsUtf8Bytes(record.claimToken, 64)) {
      return null
    }
    return { type: "claim", claimToken: record.claimToken }
  }
  if (record.type === "open_prompt") {
    return { type: "open_prompt" }
  }
  return null
}

export function parseSetupPageState(raw: unknown): SetupPageState | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const record = raw as Record<string, unknown>
  switch (record.state) {
    case "claiming":
    case "joined":
    case "opened":
      return { state: record.state }
    case "sas":
      if (typeof record.sas === "string" && /^[0-9]{6}$/.test(record.sas)) {
        return { state: "sas", sas: record.sas }
      }
      return null
    case "error":
      if (typeof record.error === "string" && (PAGE_ERRORS as readonly string[]).includes(record.error)) {
        return { state: "error", error: record.error as SetupPageError }
      }
      return null
    default:
      return null
  }
}

/**
 * EN: True when `url` is the door's `/setup` page (top-level origin + exact path).
 * JA: `url` が door の `/setup` ページ（オリジンとパスが完全一致）なら true。
 */
export function isDoorSetupPageUrl(url: string | undefined): boolean {
  if (typeof url !== "string" || url.length === 0 || exceedsUtf8Bytes(url, 6144)) {
    return false
  }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (!(LOCALHOST_DOOR_ORIGINS as readonly string[]).includes(parsed.origin)) {
    return false
  }
  return parsed.pathname === CLI_SETUP_PAGE_PATH
}

/**
 * EN: Port sender must be this extension's content script, top frame, on the door `/setup` page.
 * JA: ポート送信元は自拡張のコンテンツスクリプト・トップフレーム・door の `/setup` ページに限る。
 */
export function isTrustedSetupPortSender(
  sender: chrome.runtime.MessageSender | undefined,
  extensionId: string
): boolean {
  if (sender === undefined) {
    return false
  }
  if (sender.id !== extensionId) {
    return false
  }
  if (sender.frameId !== 0) {
    return false
  }
  if (typeof sender.tab?.id !== "number") {
    return false
  }
  return isDoorSetupPageUrl(sender.url)
}
