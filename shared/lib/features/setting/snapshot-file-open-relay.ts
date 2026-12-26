/**
 * EN: Background → prompt-window relay for snapshot_file_stage / snapshot_file_open.
 * JA: snapshot_file_stage / snapshot_file_open を背景からプロンプト窓へ中継する。
 */

import {
  SETTINGS_APPLY_CHUNK_BYTES,
  SETTINGS_APPLY_MAX_CHUNKS
} from "../sync/wire/wire.gen.ts"
import { isSafeSnapshotPath } from "../snapshot/snapshot-open-path.ts"

export const SNAPSHOT_FILE_OPEN_RELAY_CHANNEL = "bmxt.snapshotFileOpen"

const FILE_NAME_MAX = 184
const ENCODED_STAGE_MAX = SETTINGS_APPLY_CHUNK_BYTES * SETTINGS_APPLY_MAX_CHUNKS

export type SnapshotFileOpenRelayPeer = {
  deviceId: string
  browser: "chrome" | "brave" | "firefox"
}

export type SnapshotFileOpenRelayRequest =
  | { channel: typeof SNAPSHOT_FILE_OPEN_RELAY_CHANNEL; op: "resolve" }
  | {
      channel: typeof SNAPSHOT_FILE_OPEN_RELAY_CHANNEL
      op: "stage"
      deviceId: string
      browser: string
      fileName: string
      data: string
    }
  | {
      channel: typeof SNAPSHOT_FILE_OPEN_RELAY_CHANNEL
      op: "open"
      deviceId: string
      browser: string
      store: "internal" | "bridge"
      path: string
    }

export type SnapshotFileOpenRelayResponse =
  | {
      ok: true
      peer?: SnapshotFileOpenRelayPeer
      openedPath?: string
    }
  | { ok: false; reason?: "needs_cli" | "update_cli" | "unknown_browser"; detail?: string; message?: string }

function isBrowser(value: string): value is SnapshotFileOpenRelayPeer["browser"] {
  return value === "chrome" || value === "brave" || value === "firefox"
}

function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128
}

function isStageFileName(fileName: string): boolean {
  if (fileName.length < 4 || fileName.length > FILE_NAME_MAX || !fileName.endsWith(".md")) {
    return false
  }
  return /^[A-Za-z0-9._-]+$/.test(fileName)
}

function isEncodedStageData(data: unknown): data is string {
  return typeof data === "string" && data.length > 0 && data.length <= ENCODED_STAGE_MAX && /^[A-Za-z0-9_-]+$/.test(data)
}

export function parseSnapshotFileOpenRelayRequest(raw: unknown): SnapshotFileOpenRelayRequest | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const message = raw as Record<string, unknown>
  if (message.channel !== SNAPSHOT_FILE_OPEN_RELAY_CHANNEL) {
    return null
  }
  if (message.op === "resolve") {
    return { channel: SNAPSHOT_FILE_OPEN_RELAY_CHANNEL, op: "resolve" }
  }
  if (!isDeviceId(message.deviceId) || typeof message.browser !== "string" || !isBrowser(message.browser)) {
    return null
  }
  if (message.op === "stage") {
    if (typeof message.fileName !== "string" || !isStageFileName(message.fileName)) {
      return null
    }
    if (!isEncodedStageData(message.data)) {
      return null
    }
    return {
      channel: SNAPSHOT_FILE_OPEN_RELAY_CHANNEL,
      op: "stage",
      deviceId: message.deviceId.trim(),
      browser: message.browser,
      fileName: message.fileName,
      data: message.data
    }
  }
  if (message.op === "open") {
    if (message.store !== "internal" && message.store !== "bridge") {
      return null
    }
    if (typeof message.path !== "string" || !isSafeSnapshotPath(message.path)) {
      return null
    }
    return {
      channel: SNAPSHOT_FILE_OPEN_RELAY_CHANNEL,
      op: "open",
      deviceId: message.deviceId.trim(),
      browser: message.browser,
      store: message.store,
      path: message.path
    }
  }
  return null
}

export function parseSnapshotFileOpenRelayResponse(raw: unknown): SnapshotFileOpenRelayResponse | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const message = raw as Record<string, unknown>
  if (message.ok === false) {
    const reason = message.reason
    const detail = message.detail
    const text = message.message
    if (reason !== undefined && reason !== "needs_cli" && reason !== "update_cli" && reason !== "unknown_browser") {
      return null
    }
    if (detail !== undefined && typeof detail !== "string") {
      return null
    }
    if (text !== undefined && typeof text !== "string") {
      return null
    }
    return {
      ok: false,
      reason: reason === "needs_cli" || reason === "update_cli" || reason === "unknown_browser" ? reason : undefined,
      detail: typeof detail === "string" ? detail : undefined,
      message: typeof text === "string" ? text : undefined
    }
  }
  if (message.ok !== true) {
    return null
  }
  const response: SnapshotFileOpenRelayResponse = { ok: true }
  if (message.peer !== undefined) {
    if (!message.peer || typeof message.peer !== "object") {
      return null
    }
    const peer = message.peer as Record<string, unknown>
    if (!isDeviceId(peer.deviceId) || typeof peer.browser !== "string" || !isBrowser(peer.browser)) {
      return null
    }
    response.peer = { deviceId: peer.deviceId.trim(), browser: peer.browser }
  }
  if (message.openedPath !== undefined) {
    if (typeof message.openedPath !== "string" || message.openedPath.length === 0) {
      return null
    }
    response.openedPath = message.openedPath
  }
  return response
}

function sendRuntimeMessage(message: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response: unknown) => {
      const err = chrome.runtime.lastError
      if (err) {
        reject(new Error(err.message))
        return
      }
      resolve(response)
    })
  })
}

export async function sendSnapshotFileOpenRelay(
  request: SnapshotFileOpenRelayRequest
): Promise<SnapshotFileOpenRelayResponse> {
  if (typeof chrome === "undefined" || chrome.runtime?.sendMessage === undefined) {
    return { ok: false, reason: "needs_cli", message: "localhost CLI peer is not connected" }
  }
  try {
    const raw: unknown = await sendRuntimeMessage(request)
    const parsed = parseSnapshotFileOpenRelayResponse(raw)
    if (parsed === null) {
      return { ok: false, reason: "needs_cli", message: "snapshot file relay returned no response" }
    }
    return parsed
  } catch (error) {
    const message = error instanceof Error ? error.message : "localhost CLI peer is not connected"
    return { ok: false, reason: "needs_cli", detail: message, message }
  }
}
