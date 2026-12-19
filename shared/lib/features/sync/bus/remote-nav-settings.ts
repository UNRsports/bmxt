/**
 * EN: Receiver policy for peer `nav_control` (`sync -remote-nav --on|--off`).
 *     Default accept keeps existing CLI / MCP `nav -click --device` flows working.
 * JA: peer `nav_control` の受け付け方針。既定は受け付け（既存 CLI / MCP 互換）。
 */

import { SYNC_REMOTE_NAV_KEY } from "../../extension-storage/keys"

export type RemoteNavSettings = {
  accept: boolean
}

const DEFAULT_REMOTE_NAV_SETTINGS: RemoteNavSettings = {
  accept: true
}

export function normalizeRemoteNavSettings(raw: unknown): RemoteNavSettings {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_REMOTE_NAV_SETTINGS }
  }
  const record = raw as Record<string, unknown>
  if (typeof record.accept !== "boolean") {
    return { ...DEFAULT_REMOTE_NAV_SETTINGS }
  }
  return { accept: record.accept }
}

export async function loadRemoteNavSettings(): Promise<RemoteNavSettings> {
  const stored = await chrome.storage.local.get(SYNC_REMOTE_NAV_KEY)
  return normalizeRemoteNavSettings(stored[SYNC_REMOTE_NAV_KEY])
}

export async function saveRemoteNavAccept(accept: boolean): Promise<void> {
  const next: RemoteNavSettings = { accept }
  await chrome.storage.local.set({ [SYNC_REMOTE_NAV_KEY]: next })
}
