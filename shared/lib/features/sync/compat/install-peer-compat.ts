/**
 * EN: Send peer_announce on connect; remember inbound adverts (§29, §34 capabilities).
 * JA: 接続時に peer_announce を送り、受信広告を保持する（§29・§34 capabilities）。
 */

import { bytesToBase64Url, randomBytes } from "../crypto/bytes.ts"
import { recordPeerSelfAnnounce } from "../adapters/local-roster-store.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import type { CommandBusStabilizer } from "../stabilizers/command-bus.ts"
import type { PeerHostStabilizer } from "../stabilizers/peer-host.ts"
import type { SyncBusCommand, SyncDeviceId, SyncDeviceIdentity } from "../types.ts"
import { BMXT_COMPAT_FEATURES, BMXT_WIRE_PROTOCOL } from "./constants.ts"
import { advertFromOptionalFields } from "./evaluate-compat.ts"
import { collectLocalCapabilities } from "./local-capabilities.ts"
import { localExtensionProductVersion } from "./local-product-version.ts"
import { clearPeerCompat, rememberPeerCompat } from "./peer-compat-store.ts"

export type PeerCompatDeps = {
  peerHost: PeerHostStabilizer
  commandBus: CommandBusStabilizer
}

function buildLocalAnnounce(device: SyncDeviceIdentity, capabilities: string[]): SyncBusCommand {
  return {
    type: "peer_announce",
    id: bytesToBase64Url(randomBytes(8)),
    from: device.deviceId,
    wireProtocol: BMXT_WIRE_PROTOCOL,
    productVersion: localExtensionProductVersion(),
    features: [...BMXT_COMPAT_FEATURES].sort(),
    capabilities,
    browser: device.browser,
    displayName: device.displayName
  }
}

let reannounceAll: (() => Promise<void>) | null = null

/**
 * EN: Re-send peer_announce to every connected peer (e.g. after `sync -remote-nav` toggles).
 *     No-op before installPeerCompat runs.
 * JA: 接続中の全 peer へ peer_announce を再送（capability 変化時）。
 */
export async function reannouncePeerCompat(): Promise<void> {
  if (reannounceAll !== null) {
    await reannounceAll()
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
    const capabilities = await collectLocalCapabilities()
    const command = buildLocalAnnounce(device, capabilities)
    await deps.peerHost.sendCommand(remoteDeviceId, command)
  }

  async function connectedPeers(): Promise<SyncDeviceId[]> {
    const device = await loadOrCreateDeviceIdentity()
    return deps.commandBus
      .listStates()
      .filter((row) => row.state === "connected" && row.deviceId !== device.deviceId)
      .map((row) => row.deviceId)
      .sort()
  }

  async function onConnectedSetChanged(): Promise<void> {
    const connected = await connectedPeers()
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

  reannounceAll = async () => {
    for (const id of await connectedPeers()) {
      await sendAnnounce(id)
    }
  }

  deps.commandBus.onCommand((command) => {
    if (command.type !== "peer_announce") {
      return
    }
    const advert = advertFromOptionalFields({
      wireProtocol: command.wireProtocol,
      productVersion: command.productVersion,
      features: command.features,
      capabilities: command.capabilities
    })
    rememberPeerCompat(command.from, advert)
    // EN: `from` is the bound DataChannel remote (checked by the peer host). The kind and name
    //     are what the peer says about itself; BMXt-gate decides what the roster keeps.
    // JA: `from` は接続相手と照合済み（peer host）。種類と名前は相手の自己申告で、名簿に何を残すかは
    //     BMXt-gate が決める。
    void recordPeerSelfAnnounce(command.from, command.browser, command.displayName).catch((err: unknown) => {
      console.warn("[bmxt peer-compat] roster update from peer_announce failed", err)
    })
  })

  deps.commandBus.subscribeStates(() => {
    void onConnectedSetChanged()
  })
  void onConnectedSetChanged()
}
