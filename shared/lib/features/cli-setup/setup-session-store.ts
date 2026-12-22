/**
 * EN: Active `bmxt setup` session granted by the terminal (todo §33). Kept in
 *     `chrome.storage.session` (memory only, cleared on browser restart). While active and
 *     unexpired, settings pushed by `fromDeviceId` are applied without a prompt (33.5).
 * JA: 端末が許可した `bmxt setup` セッション（todo §33）。`chrome.storage.session`（メモリのみ、
 *     ブラウザ再起動で消える）に置く。有効期間中は `fromDeviceId` からの設定を確認なしで適用する（33.5）。
 */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { isWellFormedOpaqueId } from "./setup-claim-crypto.ts"

export const CLI_SETUP_SESSION_KEY = "bmxt_cli_setup_session_v1"

export type CliSetupSession = {
  setupSessionId: string
  fromDeviceId: string
  familyId: string
  expiresAtMs: number
  cliVersion: string
}

export function isCliSetupSession(raw: unknown): raw is CliSetupSession {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return false
  }
  const record = raw as Record<string, unknown>
  return (
    isWellFormedOpaqueId(record.setupSessionId) &&
    typeof record.fromDeviceId === "string" &&
    record.fromDeviceId.length > 0 &&
    !exceedsUtf8Bytes(record.fromDeviceId, 128) &&
    typeof record.familyId === "string" &&
    record.familyId.length > 0 &&
    !exceedsUtf8Bytes(record.familyId, 128) &&
    typeof record.expiresAtMs === "number" &&
    Number.isFinite(record.expiresAtMs) &&
    typeof record.cliVersion === "string" &&
    !exceedsUtf8Bytes(record.cliVersion, 32)
  )
}

function sessionArea(): chrome.storage.StorageArea | null {
  const area = chrome.storage?.session
  return area ?? null
}

export async function saveCliSetupSession(session: CliSetupSession): Promise<boolean> {
  const area = sessionArea()
  if (area === null) {
    return false
  }
  await area.set({ [CLI_SETUP_SESSION_KEY]: session })
  return true
}

/** EN: Active session or null (expired entries are removed). */
export async function loadActiveCliSetupSession(nowMs: number): Promise<CliSetupSession | null> {
  const area = sessionArea()
  if (area === null) {
    return null
  }
  const stored = await area.get(CLI_SETUP_SESSION_KEY)
  const raw: unknown = stored[CLI_SETUP_SESSION_KEY]
  if (!isCliSetupSession(raw)) {
    return null
  }
  if (nowMs >= raw.expiresAtMs) {
    await area.remove(CLI_SETUP_SESSION_KEY)
    return null
  }
  return raw
}

export async function clearCliSetupSession(): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  await area.remove(CLI_SETUP_SESSION_KEY)
}
