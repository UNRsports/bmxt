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
import { cliOffersFileTransfer, sendCliFile } from "../file-transfer/cli-file-transfer.ts"
import type { TransferWriteOptions } from "../file-transfer/transfer-options.ts"
import { isTransferCancelledError, type TransferScope } from "../file-transfer/transfer-scope.ts"
import type { SnapshotOpenStore } from "../snapshot/snapshot-open-path.ts"
import { mayOwnPeerTunnels } from "../prompt-link/prompt-realm.ts"
import { relayFileOpen, relayFileResolve, relayFileStage } from "./cli-relay.ts"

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

/*
 * EN: Background calls are relayed to the prompt document (see storage-bridge-client.ts).
 * JA: background からの呼び出しはプロンプト頁へ中継する（storage-bridge-client.ts 参照）。
 */

export async function resolveSnapshotFileOpenPeer(): Promise<SnapshotFileOpenPeerResult> {
  if (!mayOwnPeerTunnels()) {
    return await relayFileResolve()
  }
  return await resolveSnapshotFileOpenPeerDirect()
}

export async function snapshotFileStageOnCli(
  peer: SnapshotFileOpenPeer,
  fileName: string,
  bytes: Uint8Array,
  options: TransferWriteOptions = {}
): Promise<{ ok: true } | { ok: false; detail: string }> {
  if (!mayOwnPeerTunnels()) {
    return await relayFileStage(peer, fileName, bytes, options)
  }
  return await snapshotFileStageOnCliDirect(peer, fileName, async () => bytes, options.scope)
}

export async function snapshotFileOpenOnCli(
  peer: SnapshotFileOpenPeer,
  store: SnapshotOpenStore,
  path: string
): Promise<{ ok: true; openedPath: string } | { ok: false; detail: string }> {
  if (!mayOwnPeerTunnels()) {
    return await relayFileOpen(peer, store, path)
  }
  return await snapshotFileOpenOnCliDirect(peer, store, path)
}

export async function resolveSnapshotFileOpenPeerDirect(): Promise<SnapshotFileOpenPeerResult> {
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
  if (features === null || !features.includes(SNAPSHOT_FILE_OPEN_FEATURE) || !cliOffersFileTransfer(deviceId)) {
    return { ok: false, reason: "update_cli" }
  }
  const identity = await loadOrCreateDeviceIdentity()
  if (!isSnapshotFileOpenBrowser(identity.browser)) {
    return { ok: false, reason: "unknown_browser" }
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

export async function snapshotFileStageOnCliDirect(
  peer: SnapshotFileOpenPeer,
  fileName: string,
  load: () => Promise<Uint8Array>,
  scope: TransferScope | undefined
): Promise<{ ok: true } | { ok: false; detail: string }> {
  try {
    await sendCliFile(peer, "open_cache", fileName, load, scope)
    return { ok: true }
  } catch (error) {
    if (isTransferCancelledError(error)) {
      throw error
    }
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

export async function snapshotFileOpenOnCliDirect(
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
  const sent = await peerHost.sendCommandDetailed(peer.deviceId, command)
  if (sent.ok === false) {
    void wait.catch(() => undefined)
    return { ok: false, detail: sent.reason }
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
