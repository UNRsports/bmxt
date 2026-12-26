/**
 * EN: Ask the localhost CLI to stage and open a snapshot Markdown file.
 * JA: localhost CLI に snapshot Markdown の配置とオープンを依頼する。
 */

import { loadOrCreateDeviceIdentity } from "../sync/device/device-identity.ts"
import { getPeerCompat } from "../sync/compat/peer-compat-store.ts"
import { getRememberedLocalhostCliDeviceId } from "../sync/localhost-cli-peer.ts"
import { getActiveSyncStabilizers, getSyncService } from "../sync/facade/sync-service.ts"
import { bytesToBase64Url, randomBytes } from "../sync/crypto/bytes.ts"
import type { SyncBusCommand } from "../sync/types.ts"
import {
  SETTINGS_APPLY_CHUNK_BYTES,
  SETTINGS_APPLY_MAX_CHUNKS
} from "../sync/wire/wire.gen.ts"
import type { SnapshotOpenStore } from "../snapshot/snapshot-open-path.ts"
import {
  enqueueLocalhostCliTunnelOp,
  isLocalhostCliTunnelHost
} from "../sync/localhost-cli-tunnel-host.ts"
import { sendSnapshotFileOpenRelay } from "./snapshot-file-open-relay.ts"

const SNAPSHOT_FILE_OPEN_FEATURE = "snapshot_file_open"
const SNAPSHOT_FILE_OPEN_TIMEOUT_MS = 60_000

export type SnapshotFileOpenBrowser = "chrome" | "brave" | "firefox"

export type SnapshotFileOpenPeer = {
  deviceId: string
  browser: SnapshotFileOpenBrowser
}

export type SnapshotFileOpenPeerResult =
  | { ok: true; peer: SnapshotFileOpenPeer }
  | { ok: false; reason: "needs_cli" | "update_cli" | "unknown_browser" }

function isSnapshotFileOpenBrowser(value: string): value is SnapshotFileOpenBrowser {
  return value === "chrome" || value === "brave" || value === "firefox"
}

function newId(): string {
  return bytesToBase64Url(randomBytes(8))
}

function splitEncodedChunks(encoded: string): string[] {
  if (encoded.length === 0) {
    return [""]
  }
  const chunks: string[] = []
  for (let offset = 0; offset < encoded.length; offset += SETTINGS_APPLY_CHUNK_BYTES) {
    chunks.push(encoded.slice(offset, offset + SETTINGS_APPLY_CHUNK_BYTES))
  }
  return chunks
}

async function resolveSnapshotFileOpenPeerLocal(): Promise<SnapshotFileOpenPeerResult> {
  const service = getSyncService()
  await service.tryLocalhostDoor()
  const deviceId = getRememberedLocalhostCliDeviceId()
  if (deviceId === null) {
    return { ok: false, reason: "needs_cli" }
  }
  const connected = await service.listConnectedPeerDeviceIds()
  if (!connected.includes(deviceId)) {
    return { ok: false, reason: "needs_cli" }
  }
  const advert = getPeerCompat(deviceId)
  const features = advert?.features ?? null
  if (features === null || !features.includes(SNAPSHOT_FILE_OPEN_FEATURE)) {
    return { ok: false, reason: "update_cli" }
  }
  const identity = await loadOrCreateDeviceIdentity()
  if (!isSnapshotFileOpenBrowser(identity.browser)) {
    return { ok: false, reason: "unknown_browser" }
  }
  return { ok: true, peer: { deviceId, browser: identity.browser } }
}

export async function resolveSnapshotFileOpenPeer(): Promise<SnapshotFileOpenPeerResult> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendSnapshotFileOpenRelay({
      channel: "bmxt.snapshotFileOpen",
      op: "resolve"
    })
    if (relayed.ok === false) {
      return { ok: false, reason: relayed.reason ?? "needs_cli" }
    }
    if (relayed.peer === undefined) {
      return { ok: false, reason: "needs_cli" }
    }
    return { ok: true, peer: relayed.peer }
  }
  return enqueueLocalhostCliTunnelOp(() => resolveSnapshotFileOpenPeerLocal())
}

async function waitForReply(
  requestId: string,
  cliDeviceId: string,
  accept: (command: SyncBusCommand) => boolean
): Promise<SyncBusCommand> {
  const { commandBus } = getActiveSyncStabilizers()
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error("snapshot file open timed out"))
    }, SNAPSHOT_FILE_OPEN_TIMEOUT_MS)
    const unsubscribe = commandBus.onCommand((command) => {
      if (command.from !== cliDeviceId) {
        return
      }
      if (!("replyTo" in command) || command.replyTo !== requestId) {
        return
      }
      if (!accept(command)) {
        return
      }
      clearTimeout(timer)
      unsubscribe()
      resolve(command)
    })
  })
}

export async function snapshotFileStageOnCliLocal(
  peer: SnapshotFileOpenPeer,
  fileName: string,
  bytes: Uint8Array
): Promise<{ ok: true } | { ok: false; detail: string }> {
  const { peerHost } = getActiveSyncStabilizers()
  const identity = await loadOrCreateDeviceIdentity()
  const encoded = bytesToBase64Url(bytes)
  const chunks = splitEncodedChunks(encoded)
  if (chunks.length > SETTINGS_APPLY_MAX_CHUNKS) {
    return { ok: false, detail: "too_large" }
  }
  const transferId = newId()
  for (let seq = 0; seq < chunks.length; seq += 1) {
    const id = newId()
    const command: SyncBusCommand = {
      type: "snapshot_file_stage",
      id,
      from: identity.deviceId,
      browser: peer.browser,
      transferId,
      fileName,
      seq,
      total: chunks.length,
      data: chunks[seq]!
    }
    const wait = waitForReply(
      id,
      peer.deviceId,
      (reply) => reply.type === "snapshot_file_stage_result"
    )
    const sent = await peerHost.sendCommand(peer.deviceId, command)
    if (!sent) {
      return { ok: false, detail: "send_failed" }
    }
    const reply = await wait
    if (reply.type !== "snapshot_file_stage_result" || !reply.ok) {
      const detail =
        reply.type === "snapshot_file_stage_result" ? (reply.detail ?? "stage_failed") : "bad_reply"
      return { ok: false, detail }
    }
    if (seq === chunks.length - 1 && !reply.written) {
      return { ok: false, detail: reply.detail ?? "stage_failed" }
    }
  }
  return { ok: true }
}

export async function snapshotFileStageOnCli(
  peer: SnapshotFileOpenPeer,
  fileName: string,
  bytes: Uint8Array
): Promise<{ ok: true } | { ok: false; detail: string }> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendSnapshotFileOpenRelay({
      channel: "bmxt.snapshotFileOpen",
      op: "stage",
      deviceId: peer.deviceId,
      browser: peer.browser,
      fileName,
      data: bytesToBase64Url(bytes)
    })
    if (relayed.ok === false) {
      return { ok: false, detail: relayed.detail ?? relayed.message ?? "stage_failed" }
    }
    return { ok: true }
  }
  return enqueueLocalhostCliTunnelOp(() => snapshotFileStageOnCliLocal(peer, fileName, bytes))
}

export async function snapshotFileOpenOnCliLocal(
  peer: SnapshotFileOpenPeer,
  store: SnapshotOpenStore,
  path: string
): Promise<{ ok: true; openedPath: string } | { ok: false; detail: string }> {
  const { peerHost } = getActiveSyncStabilizers()
  const identity = await loadOrCreateDeviceIdentity()
  const id = newId()
  const command: SyncBusCommand = {
    type: "snapshot_file_open",
    id,
    from: identity.deviceId,
    browser: peer.browser,
    store,
    path
  }
  const wait = waitForReply(
    id,
    peer.deviceId,
    (reply) => reply.type === "snapshot_file_open_result"
  )
  const sent = await peerHost.sendCommand(peer.deviceId, command)
  if (!sent) {
    return { ok: false, detail: "send_failed" }
  }
  const reply = await wait
  if (reply.type !== "snapshot_file_open_result" || !reply.ok) {
    const detail =
      reply.type === "snapshot_file_open_result" ? (reply.detail ?? "open_failed") : "bad_reply"
    return { ok: false, detail }
  }
  const openedPath = reply.openedPath?.trim() ?? ""
  if (openedPath.length === 0) {
    return { ok: false, detail: "open_failed" }
  }
  return { ok: true, openedPath }
}

export async function snapshotFileOpenOnCli(
  peer: SnapshotFileOpenPeer,
  store: SnapshotOpenStore,
  path: string
): Promise<{ ok: true; openedPath: string } | { ok: false; detail: string }> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendSnapshotFileOpenRelay({
      channel: "bmxt.snapshotFileOpen",
      op: "open",
      deviceId: peer.deviceId,
      browser: peer.browser,
      store,
      path
    })
    if (relayed.ok === false) {
      return { ok: false, detail: relayed.detail ?? relayed.message ?? "open_failed" }
    }
    const openedPath = relayed.openedPath?.trim() ?? ""
    if (openedPath.length === 0) {
      return { ok: false, detail: "open_failed" }
    }
    return { ok: true, openedPath }
  }
  return enqueueLocalhostCliTunnelOp(() => snapshotFileOpenOnCliLocal(peer, store, path))
}
