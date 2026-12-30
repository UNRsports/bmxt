/**
 * EN: Queued file transfers to the localhost CLI, run in the prompt document.
 * JA: プロンプト頁で実行する、localhost CLI への順番待ち付きファイル転送。
 */

import { getPeerCompat } from "../sync/compat/peer-compat-store.ts"
import { loadOrCreateDeviceIdentity } from "../sync/device/device-identity.ts"
import { getActiveSyncStabilizers } from "../sync/facade/sync-service.ts"
import {
  FILE_TRANSFER_FEATURE,
  FILE_TRANSFER_UPDATE_CLI,
  downloadFile,
  uploadFile,
  type TransferPeer,
  type TransferTarget,
  type TransferTransport
} from "./file-transfer-client.ts"
import type { TransferIndexEntry } from "./transfer-options.ts"
import { noteTransferActivity } from "./transfer-progress.ts"
import { createTransferQueue } from "./transfer-queue.ts"
import { scopeOrIdle, type TransferScope } from "./transfer-scope.ts"

const queue = createTransferQueue(noteTransferActivity)

export function cliOffersFileTransfer(deviceId: string): boolean {
  const features = getPeerCompat(deviceId)?.features ?? null
  return features !== null && features.includes(FILE_TRANSFER_FEATURE)
}

async function transportFor(peer: TransferPeer): Promise<TransferTransport> {
  const { peerHost, commandBus } = getActiveSyncStabilizers()
  if (!peerHost.isChannelOpen(peer.deviceId)) {
    throw new Error("not_connected")
  }
  if (!cliOffersFileTransfer(peer.deviceId)) {
    throw new Error(FILE_TRANSFER_UPDATE_CLI)
  }
  const identity = await loadOrCreateDeviceIdentity()
  return {
    selfId: identity.deviceId,
    send: (command) => peerHost.sendCommandDetailed(peer.deviceId, command),
    waitForBudget: (timeoutMs) => peerHost.waitForSendBudget(peer.deviceId, timeoutMs),
    isOpen: () => peerHost.isChannelOpen(peer.deviceId),
    listen: (handler) => commandBus.onCommand(handler)
  }
}

export async function sendCliFile(
  peer: TransferPeer,
  target: TransferTarget,
  path: string,
  load: () => Promise<Uint8Array>,
  scope: TransferScope | undefined,
  index?: TransferIndexEntry
): Promise<void> {
  const owner = scopeOrIdle(scope)
  await queue.write(owner, `${peer.deviceId}\n${target}\n${path}`, async () => {
    const transport = await transportFor(peer)
    const bytes = await load()
    await uploadFile(transport, peer, target, path, bytes, owner, index)
  })
}

export async function receiveCliFile(
  peer: TransferPeer,
  source: "file" | "list",
  path: string,
  scope: TransferScope | undefined
): Promise<Uint8Array | null> {
  const owner = scopeOrIdle(scope)
  return await queue.read(owner, async () => {
    const transport = await transportFor(peer)
    return await downloadFile(transport, peer, source, path, owner)
  })
}
