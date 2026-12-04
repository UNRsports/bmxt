/**
 * EN: Send peer_announce on connect; remember inbound adverts (§29).
 * JA: 接続時に peer_announce を送り、受信広告を保持する（§29）。
 */

import { bytesToBase64Url, randomBytes } from "../crypto/bytes.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import type { CommandBusStabilizer } from "../stabilizers/command-bus.ts"
import type { PeerHostStabilizer } from "../stabilizers/peer-host.ts"
import type { SyncBusCommand, SyncDeviceId } from "../types.ts"
import { BMXT_COMPAT_FEATURES, BMXT_WIRE_PROTOCOL } from "./constants.ts"
import { advertFromOptionalFields } from "./evaluate-compat.ts"
import { localExtensionProductVersion } from "./local-product-version.ts"
import { clearPeerCompat, rememberPeerCompat } from "./peer-compat-store.ts"

export type PeerCompatDeps = {
  peerHost: PeerHostStabilizer
  commandBus: CommandBusStabilizer
}

function buildLocalAnnounce(from: SyncDeviceId): SyncBusCommand {
  return {
    type: "peer_announce",
    id: bytesToBase64Url(randomBytes(8)),
    from,
    wireProtocol: BMXT_WIRE_PROTOCOL,
    productVersion: localExtensionProductVersion(),
    features: [...BMXT_COMPAT_FEATURES].sort()
  }
}

/**
 * EN: Install peer_announce send/receive on the shared command bus.
 * JA: 共有コマンドバスへ peer_announce 送受信を仕込む。
 */
export function installPeerCompat(deps: PeerCompatDeps): void {
  const globalRef = globalThis as typeof globalThis & {
    __bmxt_peer_compat_installed__?: boolean
  }
  if (globalRef.__bmxt_peer_compat_installed__) {
    return
  }
  globalRef.__bmxt_peer_compat_installed__ = true

  let lastConnectedKey = ""

  async function sendAnnounce(remoteDeviceId: SyncDeviceId): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const command = buildLocalAnnounce(device.deviceId)
    await deps.peerHost.sendCommand(remoteDeviceId, command)
  }

  async function onConnectedSetChanged(): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const connected = deps.commandBus
      .listStates()
      .filter((row) => row.state === "connected" && row.deviceId !== device.deviceId)
      .map((row) => row.deviceId)
      .sort()
    const key = connected.join(",")
    if (key === lastConnectedKey) {
      return
    }
    const prev = new Set(
      lastConnectedKey.length === 0
        ? []
        : lastConnectedKey.split(",").filter((s) => s.length > 0)
    )
    lastConnectedKey = key
    for (const id of prev) {
      if (!connected.includes(id)) {
        clearPeerCompat(id)
      }
    }
    const newcomers = connected.filter((id) => !prev.has(id))
    if (newcomers.length === 0) {
      return
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 180)
    })
    for (const newbie of newcomers) {
      await sendAnnounce(newbie)
    }
  }

  deps.commandBus.onCommand((command) => {
    if (command.type !== "peer_announce") {
      return
    }
    const advert = advertFromOptionalFields({
      wireProtocol: command.wireProtocol,
      productVersion: command.productVersion,
      features: command.features
    })
    rememberPeerCompat(command.from, advert)
  })

  deps.commandBus.subscribeStates(() => {
    void onConnectedSetChanged()
  })
  void onConnectedSetChanged()
}
