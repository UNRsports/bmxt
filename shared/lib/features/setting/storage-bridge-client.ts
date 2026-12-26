import { loadOrCreateDeviceIdentity } from "../sync/device/device-identity.ts"
import { getPeerCompat } from "../sync/compat/peer-compat-store.ts"
import { getRememberedLocalhostCliDeviceId } from "../sync/localhost-cli-peer.ts"
import { getActiveSyncStabilizers, getSyncService } from "../sync/facade/sync-service.ts"
import { bytesToBase64Url, base64UrlToBytes, randomBytes } from "../sync/crypto/bytes.ts"
import type { SyncBusCommand } from "../sync/types.ts"
import {
  SETTINGS_APPLY_CHUNK_BYTES,
  SETTINGS_APPLY_MAX_CHUNKS
} from "../sync/wire/wire.gen.ts"
import {
  enqueueLocalhostCliTunnelOp,
  isLocalhostCliTunnelHost
} from "../sync/localhost-cli-tunnel-host.ts"
import { sendStorageBridgeRelay } from "./storage-bridge-relay.ts"

const STORAGE_BRIDGE_FEATURE = "storage_bridge"
const STORAGE_BRIDGE_TIMEOUT_MS = 60_000
function isStorageBridgeBrowser(value: string): value is StorageBridgeBrowser {
  return value === "chrome" || value === "brave" || value === "firefox"
}

export type StorageBridgeBrowser = "chrome" | "brave" | "firefox"

export type StorageBridgePeer = {
  deviceId: string
  browser: StorageBridgeBrowser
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

async function resolveStorageBridgePeerLocal(): Promise<
  { ok: true; peer: StorageBridgePeer } | { ok: false; message: string }
> {
  const service = getSyncService()
  await service.tryLocalhostDoor()
  const deviceId = getRememberedLocalhostCliDeviceId()
  if (deviceId === null) {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
  const connected = await service.listConnectedPeerDeviceIds()
  if (!connected.includes(deviceId)) {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
  const advert = getPeerCompat(deviceId)
  const features = advert?.features ?? null
  if (features === null || !features.includes(STORAGE_BRIDGE_FEATURE)) {
    return { ok: false, message: "localhost CLI does not offer storage_bridge" }
  }
  const identity = await loadOrCreateDeviceIdentity()
  if (!isStorageBridgeBrowser(identity.browser)) {
    return { ok: false, message: "browser kind is unknown" }
  }
  return { ok: true, peer: { deviceId, browser: identity.browser } }
}

export async function resolveStorageBridgePeer(): Promise<
  { ok: true; peer: StorageBridgePeer } | { ok: false; message: string }
> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendStorageBridgeRelay({
      channel: "bmxt.storageBridge",
      op: "resolve"
    })
    if (relayed.ok === false || relayed.peer === undefined) {
      return {
        ok: false,
        message: relayed.ok === false ? relayed.message : "localhost CLI peer is not connected"
      }
    }
    return { ok: true, peer: relayed.peer }
  }
  return enqueueLocalhostCliTunnelOp(() => resolveStorageBridgePeerLocal())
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
      reject(new Error("storage bridge timed out"))
    }, STORAGE_BRIDGE_TIMEOUT_MS)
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

export async function storageBridgePutFileLocal(
  peer: StorageBridgePeer,
  relPath: string,
  bytes: Uint8Array
): Promise<void> {
  const { peerHost } = getActiveSyncStabilizers()
  const identity = await loadOrCreateDeviceIdentity()
  const encoded = bytesToBase64Url(bytes)
  const chunks = splitEncodedChunks(encoded)
  if (chunks.length > SETTINGS_APPLY_MAX_CHUNKS) {
    throw new Error("storage bridge file is too large")
  }
  const transferId = newId()
  for (let seq = 0; seq < chunks.length; seq += 1) {
    const id = newId()
    const command: SyncBusCommand = {
      type: "storage_bridge_put",
      id,
      from: identity.deviceId,
      browser: peer.browser,
      transferId,
      relPath,
      seq,
      total: chunks.length,
      data: chunks[seq]!
    }
    const wait = waitForReply(id, peer.deviceId, (reply) => reply.type === "storage_bridge_put_result")
    const sent = await peerHost.sendCommand(peer.deviceId, command)
    if (!sent) {
      throw new Error("storage bridge send failed")
    }
    const reply = await wait
    if (reply.type !== "storage_bridge_put_result" || !reply.ok) {
      const detail = reply.type === "storage_bridge_put_result" ? reply.detail : "bad reply"
      throw new Error(detail ?? "storage bridge write failed")
    }
    if (seq === chunks.length - 1 && !reply.written) {
      throw new Error(reply.detail ?? "storage bridge write failed")
    }
  }
}

export async function storageBridgePutFile(
  peer: StorageBridgePeer,
  relPath: string,
  bytes: Uint8Array
): Promise<void> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendStorageBridgeRelay({
      channel: "bmxt.storageBridge",
      op: "put",
      deviceId: peer.deviceId,
      browser: peer.browser,
      relPath,
      data: bytesToBase64Url(bytes)
    })
    if (relayed.ok === false) {
      throw new Error(relayed.message)
    }
    return
  }
  await enqueueLocalhostCliTunnelOp(() => storageBridgePutFileLocal(peer, relPath, bytes))
}

export async function storageBridgeGetFileLocal(
  peer: StorageBridgePeer,
  relPath: string
): Promise<Uint8Array | null> {
  const { peerHost, commandBus } = getActiveSyncStabilizers()
  const identity = await loadOrCreateDeviceIdentity()
  const id = newId()
  const command: SyncBusCommand = {
    type: "storage_bridge_get",
    id,
    from: identity.deviceId,
    browser: peer.browser,
    relPath
  }

  const assembled = await new Promise<Uint8Array | null>((resolve, reject) => {
    const parts: string[] = []
    let expectedTotal = 0
    let nextSeq = 0
    let sawResult = false
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error("storage bridge timed out"))
    }, STORAGE_BRIDGE_TIMEOUT_MS)
    const unsubscribe = commandBus.onCommand((incoming) => {
      if (incoming.from !== peer.deviceId) {
        return
      }
      if (!("replyTo" in incoming) || incoming.replyTo !== id) {
        return
      }
      if (incoming.type === "storage_bridge_get_result") {
        sawResult = true
        if (!incoming.ok) {
          clearTimeout(timer)
          unsubscribe()
          reject(new Error(incoming.detail ?? "storage bridge read failed"))
          return
        }
        expectedTotal = incoming.total
        if (expectedTotal === 0) {
          clearTimeout(timer)
          unsubscribe()
          resolve(null)
        }
        return
      }
      if (incoming.type !== "storage_bridge_get_chunk") {
        return
      }
      if (!sawResult) {
        return
      }
      if (!incoming.ok) {
        clearTimeout(timer)
        unsubscribe()
        reject(new Error(incoming.detail ?? "storage bridge read failed"))
        return
      }
      if (incoming.seq !== nextSeq) {
        return
      }
      parts.push(incoming.data)
      nextSeq += 1
      if (incoming.eof || nextSeq >= expectedTotal) {
        clearTimeout(timer)
        unsubscribe()
        const decoded = base64UrlToBytes(parts.join(""))
        if (decoded === null) {
          reject(new Error("storage bridge read failed"))
          return
        }
        resolve(decoded)
      }
    })
    void peerHost.sendCommand(peer.deviceId, command).then((sent) => {
      if (!sent) {
        clearTimeout(timer)
        unsubscribe()
        reject(new Error("storage bridge send failed"))
      }
    })
  })
  return assembled
}

export async function storageBridgeGetFile(
  peer: StorageBridgePeer,
  relPath: string
): Promise<Uint8Array | null> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendStorageBridgeRelay({
      channel: "bmxt.storageBridge",
      op: "get",
      deviceId: peer.deviceId,
      browser: peer.browser,
      relPath
    })
    if (relayed.ok === false) {
      throw new Error(relayed.message)
    }
    if (relayed.data === null || relayed.data === undefined) {
      return null
    }
    if (relayed.data.length === 0) {
      return new Uint8Array()
    }
    const decoded = base64UrlToBytes(relayed.data)
    if (decoded === null) {
      throw new Error("storage bridge read failed")
    }
    return decoded
  }
  return enqueueLocalhostCliTunnelOp(() => storageBridgeGetFileLocal(peer, relPath))
}

export async function storageBridgeListFilesLocal(peer: StorageBridgePeer): Promise<string[]> {
  const { peerHost } = getActiveSyncStabilizers()
  const identity = await loadOrCreateDeviceIdentity()
  const id = newId()
  const command: SyncBusCommand = {
    type: "storage_bridge_list",
    id,
    from: identity.deviceId,
    browser: peer.browser
  }
  const wait = waitForReply(id, peer.deviceId, (reply) => reply.type === "storage_bridge_list_result")
  const sent = await peerHost.sendCommand(peer.deviceId, command)
  if (!sent) {
    throw new Error("storage bridge send failed")
  }
  const reply = await wait
  if (reply.type !== "storage_bridge_list_result" || !reply.ok) {
    const detail = reply.type === "storage_bridge_list_result" ? reply.detail : "bad reply"
    throw new Error(detail ?? "storage bridge list failed")
  }
  return reply.files
}

export async function storageBridgeListFiles(peer: StorageBridgePeer): Promise<string[]> {
  if (!isLocalhostCliTunnelHost()) {
    const relayed = await sendStorageBridgeRelay({
      channel: "bmxt.storageBridge",
      op: "list",
      deviceId: peer.deviceId,
      browser: peer.browser
    })
    if (relayed.ok === false || relayed.files === undefined) {
      throw new Error(relayed.ok === false ? relayed.message : "storage bridge list failed")
    }
    return relayed.files
  }
  return enqueueLocalhostCliTunnelOp(() => storageBridgeListFilesLocal(peer))
}
