/**
 * EN: Prompt-window listener that performs localhost CLI bridge and snapshot-file
 *     operations requested by the background command host.
 * JA: 背景のコマンド宿主から依頼された localhost CLI の bridge / snapshot ファイル操作を、
 *     プロンプト窓が実行する。
 */

import { base64UrlToBytes, bytesToBase64Url } from "./crypto/bytes.ts"
import {
  clearLocalhostCliTunnelHost,
  enqueueLocalhostCliTunnelOp,
  isLocalhostCliTunnelHost,
  markLocalhostCliTunnelHost
} from "./localhost-cli-tunnel-host.ts"
import { getRememberedLocalhostCliDeviceId } from "./localhost-cli-peer.ts"
import {
  resolveStorageBridgePeer,
  storageBridgeGetFileLocal,
  storageBridgeListFilesLocal,
  storageBridgePutFileLocal
} from "../setting/storage-bridge-client.ts"
import {
  isStorageBridgeRelaySender,
  parseStorageBridgeRelayRequest,
  STORAGE_BRIDGE_RELAY_CHANNEL,
  type StorageBridgeRelayResponse
} from "../setting/storage-bridge-relay.ts"
import {
  resolveSnapshotFileOpenPeer,
  snapshotFileOpenOnCliLocal,
  snapshotFileStageOnCliLocal
} from "../setting/snapshot-file-open-client.ts"
import {
  parseSnapshotFileOpenRelayRequest,
  SNAPSHOT_FILE_OPEN_RELAY_CHANNEL,
  type SnapshotFileOpenRelayResponse
} from "../setting/snapshot-file-open-relay.ts"

let installed = false

function peerMatchesRememberedCli(deviceId: string): boolean {
  const remembered = getRememberedLocalhostCliDeviceId()
  return remembered !== null && remembered === deviceId
}

async function handleStorageBridge(raw: unknown): Promise<StorageBridgeRelayResponse> {
  const request = parseStorageBridgeRelayRequest(raw)
  if (request === null) {
    return { ok: false, message: "storage bridge relay rejected" }
  }
  if (request.op === "resolve") {
    const resolved = await resolveStorageBridgePeer()
    if (resolved.ok === false) {
      return { ok: false, message: resolved.message }
    }
    return { ok: true, peer: resolved.peer }
  }
  if (!peerMatchesRememberedCli(request.deviceId)) {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
  const peer = { deviceId: request.deviceId, browser: request.browser as "chrome" | "brave" | "firefox" }
  if (request.op === "list") {
    const files = await enqueueLocalhostCliTunnelOp(() => storageBridgeListFilesLocal(peer))
    return { ok: true, files }
  }
  if (request.op === "get") {
    const bytes = await enqueueLocalhostCliTunnelOp(() => storageBridgeGetFileLocal(peer, request.relPath))
    if (bytes === null) {
      return { ok: true, data: null }
    }
    return { ok: true, data: bytes.length === 0 ? "" : bytesToBase64Url(bytes) }
  }
  const bytes = request.data.length === 0 ? new Uint8Array() : base64UrlToBytes(request.data)
  if (bytes === null) {
    return { ok: false, message: "storage bridge relay rejected" }
  }
  await enqueueLocalhostCliTunnelOp(() => storageBridgePutFileLocal(peer, request.relPath, bytes))
  return { ok: true }
}

async function handleSnapshotFileOpen(raw: unknown): Promise<SnapshotFileOpenRelayResponse> {
  const request = parseSnapshotFileOpenRelayRequest(raw)
  if (request === null) {
    return { ok: false, reason: "needs_cli", message: "snapshot file relay rejected" }
  }
  if (request.op === "resolve") {
    const resolved = await resolveSnapshotFileOpenPeer()
    if (resolved.ok === false) {
      return { ok: false, reason: resolved.reason }
    }
    return { ok: true, peer: resolved.peer }
  }
  if (!peerMatchesRememberedCli(request.deviceId)) {
    return { ok: false, detail: "needs_cli" }
  }
  const peer = { deviceId: request.deviceId, browser: request.browser as "chrome" | "brave" | "firefox" }
  if (request.op === "stage") {
    const bytes = base64UrlToBytes(request.data)
    if (bytes === null) {
      return { ok: false, detail: "stage_failed" }
    }
    const staged = await enqueueLocalhostCliTunnelOp(() =>
      snapshotFileStageOnCliLocal(peer, request.fileName, bytes)
    )
    if (staged.ok === false) {
      return { ok: false, detail: staged.detail }
    }
    return { ok: true }
  }
  const opened = await enqueueLocalhostCliTunnelOp(() =>
    snapshotFileOpenOnCliLocal(peer, request.store, request.path)
  )
  if (opened.ok === false) {
    return { ok: false, detail: opened.detail }
  }
  return { ok: true, openedPath: opened.openedPath }
}

function onTunnelRelayMessage(
  raw: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: unknown) => void
): boolean {
  if (!isLocalhostCliTunnelHost() || !isStorageBridgeRelaySender(sender)) {
    return false
  }
  if (!raw || typeof raw !== "object") {
    return false
  }
  const channel = (raw as { channel?: unknown }).channel
  if (channel === STORAGE_BRIDGE_RELAY_CHANNEL) {
    void handleStorageBridge(raw)
      .then((response) => {
        sendResponse(response)
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "storage bridge write failed"
        sendResponse({ ok: false, message })
      })
    return true
  }
  if (channel === SNAPSHOT_FILE_OPEN_RELAY_CHANNEL) {
    void handleSnapshotFileOpen(raw)
      .then((response) => {
        sendResponse(response)
      })
      .catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : "open_failed"
        sendResponse({ ok: false, detail })
      })
    return true
  }
  return false
}

/** EN: Mark this prompt window as the CLI tunnel host and accept background relays. */
export function startLocalhostCliTunnelHost(): void {
  markLocalhostCliTunnelHost()
  if (installed) {
    return
  }
  if (typeof chrome === "undefined" || chrome.runtime?.onMessage === undefined) {
    return
  }
  installed = true
  chrome.runtime.onMessage.addListener(onTunnelRelayMessage)
}

export function stopLocalhostCliTunnelHost(): void {
  clearLocalhostCliTunnelHost()
  if (!installed) {
    return
  }
  installed = false
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage !== undefined) {
    chrome.runtime.onMessage.removeListener(onTunnelRelayMessage)
  }
}
