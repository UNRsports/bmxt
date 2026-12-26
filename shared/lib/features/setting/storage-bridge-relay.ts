/**
 * EN: Background → prompt-window relay for storage_bridge. The prompt window
 *     owns the localhost CLI DataChannel; the service worker does not.
 * JA: storage_bridge を背景からプロンプト窓へ中継する。localhost CLI の
 *     DataChannel はプロンプト窓が持ち、service worker は持たない。
 */

import {
  SETTINGS_APPLY_CHUNK_BYTES,
  SETTINGS_APPLY_MAX_CHUNKS
} from "../sync/wire/wire.gen.ts"

export const STORAGE_BRIDGE_RELAY_CHANNEL = "bmxt.storageBridge"

const REL_PATH_MAX = 192
const ENCODED_PUT_MAX = SETTINGS_APPLY_CHUNK_BYTES * SETTINGS_APPLY_MAX_CHUNKS

export type StorageBridgeRelayRequest =
  | { channel: typeof STORAGE_BRIDGE_RELAY_CHANNEL; op: "resolve" }
  | {
      channel: typeof STORAGE_BRIDGE_RELAY_CHANNEL
      op: "put"
      deviceId: string
      browser: string
      relPath: string
      data: string
    }
  | {
      channel: typeof STORAGE_BRIDGE_RELAY_CHANNEL
      op: "get"
      deviceId: string
      browser: string
      relPath: string
    }
  | {
      channel: typeof STORAGE_BRIDGE_RELAY_CHANNEL
      op: "list"
      deviceId: string
      browser: string
    }

export type StorageBridgeRelayPeer = {
  deviceId: string
  browser: "chrome" | "brave" | "firefox"
}

export type StorageBridgeRelayResponse =
  | { ok: true; peer?: StorageBridgeRelayPeer; data?: string | null; files?: string[] }
  | { ok: false; message: string }

function isBrowser(value: string): value is StorageBridgeRelayPeer["browser"] {
  return value === "chrome" || value === "brave" || value === "firefox"
}

function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128
}

export function isStorageBridgeRelayPath(relPath: string): boolean {
  if (relPath.length === 0 || relPath.length > REL_PATH_MAX) {
    return false
  }
  if (relPath.startsWith("/") || relPath.includes("\\") || relPath.includes("..")) {
    return false
  }
  return /^[A-Za-z0-9._/-]+$/.test(relPath)
}

function isEncodedPutData(data: unknown): data is string {
  if (typeof data !== "string" || data.length > ENCODED_PUT_MAX) {
    return false
  }
  if (data.length === 0) {
    return true
  }
  return /^[A-Za-z0-9_-]+$/.test(data)
}

export function parseStorageBridgeRelayRequest(raw: unknown): StorageBridgeRelayRequest | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const message = raw as Record<string, unknown>
  if (message.channel !== STORAGE_BRIDGE_RELAY_CHANNEL) {
    return null
  }
  if (message.op === "resolve") {
    return { channel: STORAGE_BRIDGE_RELAY_CHANNEL, op: "resolve" }
  }
  if (!isDeviceId(message.deviceId) || typeof message.browser !== "string" || !isBrowser(message.browser)) {
    return null
  }
  if (message.op === "list") {
    return {
      channel: STORAGE_BRIDGE_RELAY_CHANNEL,
      op: "list",
      deviceId: message.deviceId.trim(),
      browser: message.browser
    }
  }
  if (typeof message.relPath !== "string" || !isStorageBridgeRelayPath(message.relPath)) {
    return null
  }
  if (message.op === "get") {
    return {
      channel: STORAGE_BRIDGE_RELAY_CHANNEL,
      op: "get",
      deviceId: message.deviceId.trim(),
      browser: message.browser,
      relPath: message.relPath
    }
  }
  if (message.op === "put" && isEncodedPutData(message.data)) {
    return {
      channel: STORAGE_BRIDGE_RELAY_CHANNEL,
      op: "put",
      deviceId: message.deviceId.trim(),
      browser: message.browser,
      relPath: message.relPath,
      data: message.data
    }
  }
  return null
}

export function parseStorageBridgeRelayResponse(raw: unknown): StorageBridgeRelayResponse | null {
  if (!raw || typeof raw !== "object") {
    return null
  }
  const message = raw as Record<string, unknown>
  if (message.ok === false) {
    if (typeof message.message !== "string" || message.message.length === 0) {
      return null
    }
    return { ok: false, message: message.message }
  }
  if (message.ok !== true) {
    return null
  }
  const response: StorageBridgeRelayResponse = { ok: true }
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
  if (message.data !== undefined) {
    if (message.data === null) {
      response.data = null
    } else if (typeof message.data === "string") {
      response.data = message.data
    } else {
      return null
    }
  }
  if (message.files !== undefined) {
    if (!Array.isArray(message.files)) {
      return null
    }
    const files: string[] = []
    for (const item of message.files) {
      if (typeof item !== "string" || !isStorageBridgeRelayPath(item)) {
        return null
      }
      files.push(item)
    }
    response.files = files
  }
  return response
}

/** EN: Relay sender must be this extension's background, not a content script or page. */
export function isStorageBridgeRelaySender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) {
    return false
  }
  if (sender.tab !== undefined) {
    return false
  }
  return true
}

export async function sendStorageBridgeRelay(
  request: StorageBridgeRelayRequest
): Promise<StorageBridgeRelayResponse> {
  if (typeof chrome === "undefined" || chrome.runtime?.sendMessage === undefined) {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
  try {
    const raw: unknown = await chrome.runtime.sendMessage(request)
    const parsed = parseStorageBridgeRelayResponse(raw)
    if (parsed === null) {
      return { ok: false, message: "localhost CLI peer is not connected" }
    }
    return parsed
  } catch {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
}
