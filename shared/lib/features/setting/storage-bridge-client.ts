import { loadOrCreateDeviceIdentity } from "../sync/device/device-identity.ts"
import { getPeerCompat } from "../sync/compat/peer-compat-store.ts"
import { getRememberedLocalhostCliDeviceId } from "../sync/localhost-cli-peer.ts"
import { getActiveSyncStabilizers, getSyncService } from "../sync/facade/sync-service.ts"
import { bytesToBase64Url, base64UrlToBytes, randomBytes } from "../sync/crypto/bytes.ts"
import type { SyncBusCommand } from "../sync/types.ts"
import { mayOwnPeerTunnels } from "../prompt-link/prompt-realm.ts"
import { relayBridgeGet, relayBridgeList, relayBridgePut, relayBridgeResolve } from "./cli-relay.ts"
import {
  SETTINGS_APPLY_CHUNK_BYTES,
  SETTINGS_APPLY_MAX_CHUNKS
} from "../sync/wire/wire.gen.ts"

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

type StorageBridgePeerResult = { ok: true; peer: StorageBridgePeer } | { ok: false; message: string }

/*
 * EN: The exported calls run in place in the prompt document. From the background they are
 *     relayed there, because only the prompt document owns the CLI tunnel.
 * JA: 公開関数はプロンプト頁ではその場で実行する。CLI トンネルを持つのはプロンプト頁だけなので、
 *     background からはそこへ中継する。
 */

export async function resolveStorageBridgePeer(): Promise<StorageBridgePeerResult> {
  if (!mayOwnPeerTunnels()) {
    return await relayBridgeResolve()
  }
  return await resolveStorageBridgePeerDirect()
}

export async function storageBridgePutFile(
  peer: StorageBridgePeer,
  relPath: string,
  bytes: Uint8Array
): Promise<void> {
  if (!mayOwnPeerTunnels()) {
    await relayBridgePut(peer, relPath, bytes)
    return
  }
  await storageBridgePutFileDirect(peer, relPath, bytes)
}

export async function storageBridgeGetFile(
  peer: StorageBridgePeer,
  relPath: string
): Promise<Uint8Array | null> {
  if (!mayOwnPeerTunnels()) {
    return await relayBridgeGet(peer, relPath)
  }
  return await storageBridgeGetFileDirect(peer, relPath)
}

export async function storageBridgeListFiles(peer: StorageBridgePeer): Promise<string[]> {
  if (!mayOwnPeerTunnels()) {
    return await relayBridgeList(peer)
  }
  return await storageBridgeListFilesDirect(peer)
}

/** EN: The localhost CLI remembered by this document, without trying to connect. */
export async function rememberedStorageBridgePeer(): Promise<StorageBridgePeer | null> {
  const deviceId = getRememberedLocalhostCliDeviceId()
  if (deviceId === null) {
    return null
  }
  const identity = await loadOrCreateDeviceIdentity()
  if (!isStorageBridgeBrowser(identity.browser)) {
    return null
  }
  return { deviceId, browser: identity.browser }
}

export async function resolveStorageBridgePeerDirect(): Promise<StorageBridgePeerResult> {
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

export async function storageBridgePutFileDirect(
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

export async function storageBridgeGetFileDirect(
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

export async function storageBridgeListFilesDirect(peer: StorageBridgePeer): Promise<string[]> {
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
