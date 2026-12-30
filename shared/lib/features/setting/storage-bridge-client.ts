import { cliOffersFileTransfer, receiveCliFile, sendCliFile } from "../file-transfer/cli-file-transfer.ts"
import { FILE_TRANSFER_UPDATE_CLI } from "../file-transfer/file-transfer-client.ts"
import type { TransferIndexEntry, TransferWriteOptions } from "../file-transfer/transfer-options.ts"
import type { TransferScope } from "../file-transfer/transfer-scope.ts"
import { loadOrCreateDeviceIdentity } from "../sync/device/device-identity.ts"
import { getPeerCompat } from "../sync/compat/peer-compat-store.ts"
import { getRememberedLocalhostCliDeviceId } from "../sync/localhost-cli-peer.ts"
import { getSyncService } from "../sync/facade/sync-service.ts"
import { DISCONNECTED_GRACE_MS } from "../sync/wire/wire.gen.ts"
import { mayOwnPeerTunnels } from "../prompt-link/prompt-realm.ts"
import { relayBridgeGet, relayBridgeList, relayBridgePut, relayBridgeResolve } from "./cli-relay.ts"
import { parseRelayFileList } from "./cli-relay-protocol.ts"

const STORAGE_BRIDGE_FEATURE = "storage_bridge"
function isStorageBridgeBrowser(value: string): value is StorageBridgeBrowser {
  return value === "chrome" || value === "brave" || value === "firefox"
}

export type StorageBridgeBrowser = "chrome" | "brave" | "firefox"

export type StorageBridgePeer = {
  deviceId: string
  browser: StorageBridgeBrowser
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
  bytes: Uint8Array,
  options: TransferWriteOptions = {}
): Promise<void> {
  if (!mayOwnPeerTunnels()) {
    await relayBridgePut(peer, relPath, bytes, options)
    return
  }
  await storageBridgePutFileDirect(peer, relPath, async () => bytes, options.scope, options.index)
}

export async function storageBridgeGetFile(
  peer: StorageBridgePeer,
  relPath: string,
  scope?: TransferScope
): Promise<Uint8Array | null> {
  if (!mayOwnPeerTunnels()) {
    return await relayBridgeGet(peer, relPath, scope)
  }
  return await storageBridgeGetFileDirect(peer, relPath, scope)
}

export async function storageBridgeListFiles(peer: StorageBridgePeer, scope?: TransferScope): Promise<string[]> {
  if (!mayOwnPeerTunnels()) {
    return await relayBridgeList(peer, scope)
  }
  return await storageBridgeListFilesDirect(peer, scope)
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

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export async function resolveStorageBridgePeerDirect(): Promise<StorageBridgePeerResult> {
  const service = getSyncService()
  let door = await service.tryLocalhostDoor()
  const deviceId = getRememberedLocalhostCliDeviceId()
  if (deviceId === null) {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
  let connected = await service.listConnectedPeerDeviceIds()
  const doorUnreachable = door.ok === false && door.skipped === true
  if (!connected.includes(deviceId) && doorUnreachable === false) {
    // EN: Door is reachable but the tunnel is still coming back from a transient drop.
    // JA: door には届くが、一時断からの復帰途中なら猶予のあいだ再確認する。
    const deadline = Date.now() + DISCONNECTED_GRACE_MS
    while (!connected.includes(deviceId) && Date.now() < deadline) {
      await sleepMs(200)
      door = await service.tryLocalhostDoor()
      connected = await service.listConnectedPeerDeviceIds()
      if (door.skipped === true && door.ok === false) {
        break
      }
    }
  }
  if (!connected.includes(deviceId)) {
    return { ok: false, message: "localhost CLI peer is not connected" }
  }
  const advert = getPeerCompat(deviceId)
  const features = advert?.features ?? null
  if (features === null || !features.includes(STORAGE_BRIDGE_FEATURE)) {
    return { ok: false, message: "localhost CLI does not offer storage_bridge" }
  }
  if (!cliOffersFileTransfer(deviceId)) {
    return { ok: false, message: FILE_TRANSFER_UPDATE_CLI }
  }
  const identity = await loadOrCreateDeviceIdentity()
  if (!isStorageBridgeBrowser(identity.browser)) {
    return { ok: false, message: "browser kind is unknown" }
  }
  return { ok: true, peer: { deviceId, browser: identity.browser } }
}

export async function storageBridgePutFileDirect(
  peer: StorageBridgePeer,
  relPath: string,
  load: () => Promise<Uint8Array>,
  scope: TransferScope | undefined,
  index: TransferIndexEntry | undefined
): Promise<void> {
  await sendCliFile(peer, "bridge", relPath, load, scope, index)
}

export async function storageBridgeGetFileDirect(
  peer: StorageBridgePeer,
  relPath: string,
  scope?: TransferScope
): Promise<Uint8Array | null> {
  return await receiveCliFile(peer, "file", relPath, scope)
}

export async function storageBridgeListFilesDirect(
  peer: StorageBridgePeer,
  scope?: TransferScope
): Promise<string[]> {
  const bytes = await receiveCliFile(peer, "list", "", scope)
  if (bytes === null) {
    throw new Error("storage bridge list failed")
  }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error("storage bridge list failed")
  }
  const files = parseRelayFileList(raw)
  if (files === null) {
    throw new Error("storage bridge list failed")
  }
  return files
}
