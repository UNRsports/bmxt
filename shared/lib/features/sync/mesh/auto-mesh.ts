/**
 * EN: After a manual handshake with any Family member, complete a full mesh by
 *     announcing live peers and relaying directed offer/answer one hop. Every decision
 *     (who offers, whom to announce, forward / accept / drop a signal, retry budget) is
 *     Rust (`bmxt_sync::mesh`, shared with the CLI hub); this file keeps the sessions,
 *     timers and sends.
 * JA: Family の誰か1台と手動握手したあと、生存 peer の広告と1ホップ中継で
 *     directed offer/answer を回しフルメッシュを完成させる。判断（誰が offer するか ·
 *     誰に広告するか · 信号の転送 / 受理 / 破棄 · 再試行の予算）はすべて Rust
 *     （`bmxt_sync::mesh`、CLI ハブと共有）。このファイルはセッション · タイマー · 送信だけ。
 */

import { bytesToBase64Url, randomBytes } from "../crypto/bytes.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import { loadFamilyMembership } from "../device/family-membership.ts"
import { loadLocalRoster, upsertLocalRosterMember } from "../adapters/local-roster-store.ts"
import type { CommandBusStabilizer } from "../stabilizers/command-bus.ts"
import type { DiscoveryStabilizer } from "../stabilizers/discovery.ts"
import type { PeerHostStabilizer } from "../stabilizers/peer-host.ts"
import type { SyncBusCommand, SyncDeviceId } from "../types.ts"
import {
  meshAnnounce,
  meshConnected,
  meshLive,
  meshOfferFailed,
  meshOfferStart,
  meshPeersPlan,
  meshSignalRoute,
  peerName,
  type MeshSnapshotInput
} from "../decide/sync-decide.ts"
import { refreshSyncLinkStatusFromBus } from "../link/sync-link-bridge.ts"
import { isSyncMasterEnabled } from "../sync-master-gate.ts"

const REMESH_DEBOUNCE_MS = 400

type AutoMeshDeps = {
  peerHost: PeerHostStabilizer
  commandBus: CommandBusStabilizer
  discovery: DiscoveryStabilizer
}

type AutoMeshGlobal = typeof globalThis & {
  __bmxt_auto_mesh_installed__?: boolean
  __bmxt_request_family_remesh__?: (reason: string) => void
}

/**
 * EN: Ask the installed auto-mesh to re-announce / re-offer (door reconnect, etc.).
 * JA: インストール済み auto-mesh に再広告／再 offer を依頼（door 再接続など）。
 */
export function requestFamilyRemesh(reason: string): void {
  const globalRef = globalThis as AutoMeshGlobal
  const fn = globalRef.__bmxt_request_family_remesh__
  if (typeof fn === "function") {
    fn(reason)
  }
}

/**
 * EN: Wire automatic mesh completion into the in-page SyncService (idempotent).
 * JA: プロンプト内 SyncService へ自動メッシュ補完を配線（冪等）。
 */
export function installAutoMesh(deps: AutoMeshDeps): void {
  const globalRef = globalThis as AutoMeshGlobal
  if (globalRef.__bmxt_auto_mesh_installed__) {
    return
  }
  globalRef.__bmxt_auto_mesh_installed__ = true

  /** EN: remoteId → introducer (relay) device id */
  const relayByRemote = new Map<SyncDeviceId, SyncDeviceId>()
  /** EN: remotes we already started a directed offer for (until connected / timeout) */
  const offerBusyUntil = new Map<SyncDeviceId, number>()
  /** EN: directed-offer attempt counts (cleared when the peer becomes live) */
  const offerAttempts = new Map<SyncDeviceId, number>()
  const offerRetryTimers = new Map<SyncDeviceId, ReturnType<typeof setTimeout>>()
  let lastConnectedKey = ""
  let remeshTimer: ReturnType<typeof setTimeout> | null = null
  let remeshRunning = false

  function snapshot(selfDeviceId: SyncDeviceId): MeshSnapshotInput {
    const peers: MeshSnapshotInput["peers"] = []
    for (const remoteId of deps.peerHost.listBoundRemoteDeviceIds()) {
      peers.push({
        deviceId: remoteId,
        state: deps.peerHost.getConnectionState(remoteId),
        channelOpen: deps.peerHost.isChannelOpen(remoteId)
      })
    }
    const busyUntil: MeshSnapshotInput["busyUntil"] = []
    for (const [deviceId, untilMs] of offerBusyUntil) {
      busyUntil.push({ deviceId, untilMs })
    }
    return { selfDeviceId, nowMs: Date.now(), peers, busyUntil }
  }

  function forgetExpired(expired: readonly SyncDeviceId[]): void {
    for (const remoteId of expired) {
      offerBusyUntil.delete(remoteId)
    }
  }

  function clearOfferRetryTimer(remoteId: SyncDeviceId): void {
    const timer = offerRetryTimers.get(remoteId)
    if (timer !== undefined) {
      clearTimeout(timer)
      offerRetryTimers.delete(remoteId)
    }
  }

  function noteOfferEdgeLive(remoteId: SyncDeviceId): void {
    offerAttempts.delete(remoteId)
    offerBusyUntil.delete(remoteId)
    clearOfferRetryTimer(remoteId)
  }

  async function scheduleOfferRetry(args: {
    remoteDeviceId: SyncDeviceId
    remoteDisplayName: string
    relayDeviceId: SyncDeviceId
    reason: string
  }): Promise<void> {
    const attempts = offerAttempts.get(args.remoteDeviceId) ?? 0
    const policy = await meshOfferFailed(attempts)
    if (!policy.retry) {
      console.warn(
        `[bmxt mesh] directed offer gave up → ${args.remoteDeviceId} after ${attempts} attempts (${args.reason})`
      )
      return
    }
    clearOfferRetryTimer(args.remoteDeviceId)
    console.warn(
      `[bmxt mesh] directed offer retry in ${policy.delayMs}ms → ${args.remoteDeviceId} ` +
        `(next ${attempts + 1}/${policy.maxAttempts}; ${args.reason})`
    )
    const timer = setTimeout(() => {
      offerRetryTimers.delete(args.remoteDeviceId)
      runSafely("retry", () =>
        startDirectedOffer({
          remoteDeviceId: args.remoteDeviceId,
          remoteDisplayName: args.remoteDisplayName,
          relayDeviceId: args.relayDeviceId
        })
      )
    }, policy.delayMs)
    offerRetryTimers.set(args.remoteDeviceId, timer)
  }

  async function displayNameOf(deviceId: SyncDeviceId): Promise<string> {
    const roster = await loadLocalRoster()
    const known = await deps.discovery.listKnown()
    return peerName({
      deviceId,
      roster: roster?.members ?? [],
      known
    })
  }

  async function rememberPeer(deviceId: SyncDeviceId, displayName: string): Promise<void> {
    const membership = await loadFamilyMembership()
    if (membership === null) {
      return
    }
    await deps.discovery.rememberManual({
      deviceId,
      displayName,
      familyId: membership.familyId,
      endpointHint: null,
      discoveredAt: new Date().toISOString(),
      source: "manual"
    })
    await upsertLocalRosterMember({
      deviceId,
      displayName,
      browser: "unknown",
      familyId: membership.familyId,
      updatedAt: new Date().toISOString(),
      endpointHint: null
    })
  }

  async function sendTo(remoteId: SyncDeviceId, command: SyncBusCommand): Promise<boolean> {
    return deps.peerHost.sendCommand(remoteId, command)
  }

  async function announceToNeighbor(neighborId: SyncDeviceId): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const peerIds = await meshAnnounce({
      snapshot: snapshot(device.deviceId),
      neighborDeviceId: neighborId
    })
    const named: Array<{ deviceId: SyncDeviceId; displayName: string }> = []
    for (const peerId of peerIds) {
      named.push({
        deviceId: peerId,
        displayName: await displayNameOf(peerId)
      })
    }
    const command: SyncBusCommand = {
      type: "mesh_peers",
      id: bytesToBase64Url(randomBytes(8)),
      from: device.deviceId,
      peers: named
    }
    const sent = await sendTo(neighborId, command)
    if (!sent) {
      console.warn(`[bmxt mesh] announce_to_neighbor failed → ${neighborId}`)
    }
  }

  async function startDirectedOffer(args: {
    remoteDeviceId: SyncDeviceId
    remoteDisplayName: string
    relayDeviceId: SyncDeviceId
  }): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const membership = await loadFamilyMembership()
    const decision = await meshOfferStart({
      snapshot: snapshot(device.deviceId),
      remoteDeviceId: args.remoteDeviceId,
      attempts: offerAttempts.get(args.remoteDeviceId) ?? 0,
      syncEnabled: isSyncMasterEnabled(),
      hasFamily: membership !== null
    })
    forgetExpired(decision.expired)
    if (decision.kind === "skip" || membership === null) {
      return
    }
    if (decision.kind === "live") {
      noteOfferEdgeLive(args.remoteDeviceId)
      return
    }
    if (decision.closeFirst) {
      await deps.peerHost.closeSession(args.remoteDeviceId)
      deps.commandBus.discardState(args.remoteDeviceId)
    }
    if (decision.kind === "busy") {
      return
    }
    offerAttempts.set(args.remoteDeviceId, decision.attempt)
    offerBusyUntil.set(args.remoteDeviceId, decision.busyUntilMs)
    relayByRemote.set(args.remoteDeviceId, args.relayDeviceId)
    await rememberPeer(args.remoteDeviceId, args.remoteDisplayName)
    console.info(
      `[bmxt mesh] directed offer start → ${args.remoteDeviceId} via ${args.relayDeviceId} ` +
        `(${decision.attempt}/${decision.maxAttempts})`
    )
    let bundle: { sessionId: string; sdp: string; ice: string[] }
    try {
      bundle = await deps.peerHost.createDirectedOfferHandshake(args.remoteDeviceId)
    } catch (err) {
      offerBusyUntil.delete(args.remoteDeviceId)
      console.warn(`[bmxt mesh] directed offer create failed → ${args.remoteDeviceId}`, err)
      await scheduleOfferRetry({
        remoteDeviceId: args.remoteDeviceId,
        remoteDisplayName: args.remoteDisplayName,
        relayDeviceId: args.relayDeviceId,
        reason: "create-failed"
      })
      return
    }
    const signal: SyncBusCommand = {
      type: "mesh_signal",
      id: bytesToBase64Url(randomBytes(8)),
      from: device.deviceId,
      targetDeviceId: args.remoteDeviceId,
      originDeviceId: device.deviceId,
      originDisplayName: device.displayName,
      familyId: membership.familyId,
      role: "offer",
      sessionId: bundle.sessionId,
      sdp: bundle.sdp,
      ice: bundle.ice
    }
    const sent = await sendTo(args.relayDeviceId, signal)
    if (!sent) {
      offerBusyUntil.delete(args.remoteDeviceId)
      await deps.peerHost.closeSession(args.remoteDeviceId)
      console.warn(
        `[bmxt mesh] directed offer send failed → ${args.remoteDeviceId} via ${args.relayDeviceId}`
      )
      await scheduleOfferRetry({
        remoteDeviceId: args.remoteDeviceId,
        remoteDisplayName: args.remoteDisplayName,
        relayDeviceId: args.relayDeviceId,
        reason: "send-failed"
      })
    }
  }

  async function handleMeshPeers(command: Extract<SyncBusCommand, { type: "mesh_peers" }>): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const introducer = command.from
    const plan = await meshPeersPlan({
      snapshot: snapshot(device.deviceId),
      peers: command.peers,
      syncEnabled: isSyncMasterEnabled()
    })
    forgetExpired(plan.expired)
    for (const peer of plan.remember) {
      relayByRemote.set(peer.deviceId, introducer)
      await rememberPeer(peer.deviceId, peer.displayName)
    }
    for (const target of plan.offers) {
      await startDirectedOffer({
        remoteDeviceId: target.deviceId,
        remoteDisplayName: target.displayName,
        relayDeviceId: introducer
      })
    }
  }

  async function handleMeshSignal(
    command: Extract<SyncBusCommand, { type: "mesh_signal" }>
  ): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const membership = await loadFamilyMembership()
    const decision = await meshSignalRoute({
      snapshot: snapshot(device.deviceId),
      familyId: membership === null ? null : membership.familyId,
      syncEnabled: isSyncMasterEnabled(),
      via: command.from,
      signal: command
    })
    if (decision.route === "drop" || membership === null) {
      return
    }
    if (decision.route === "forward") {
      const hop: SyncBusCommand = {
        ...command,
        id: bytesToBase64Url(randomBytes(8)),
        from: device.deviceId
      }
      await sendTo(command.targetDeviceId, hop)
      return
    }

    if (decision.route === "accept_offer") {
      await rememberPeer(command.originDeviceId, decision.rememberName)
      relayByRemote.set(command.originDeviceId, command.from)
      let accepted: {
        sessionId: string
        sdp: string
        ice: string[]
        remoteDeviceId: SyncDeviceId
      }
      try {
        accepted = await deps.peerHost.acceptOfferHandshake({
          v: 1,
          role: "offer",
          sessionId: command.sessionId,
          fromDeviceId: command.originDeviceId,
          fromDisplayName: command.originDisplayName,
          familyId: command.familyId,
          toDeviceId: device.deviceId,
          sdp: command.sdp,
          ice: command.ice
        })
      } catch (err) {
        console.warn(`[bmxt mesh] accept offer failed from ${command.originDeviceId}`, err)
        return
      }
      deps.commandBus.discardState("pending-offer")
      await deps.commandBus.connect(accepted.remoteDeviceId)
      const answer: SyncBusCommand = {
        type: "mesh_signal",
        id: bytesToBase64Url(randomBytes(8)),
        from: device.deviceId,
        targetDeviceId: command.originDeviceId,
        originDeviceId: device.deviceId,
        originDisplayName: device.displayName,
        familyId: membership.familyId,
        role: "answer",
        sessionId: accepted.sessionId,
        sdp: accepted.sdp,
        ice: accepted.ice
      }
      const sent = await sendTo(command.from, answer)
      if (!sent) {
        console.warn(`[bmxt mesh] answer send failed via ${command.from}`)
      }
      await refreshSyncLinkStatusFromBus()
      return
    }

    try {
      await deps.peerHost.applyAnswerHandshake({
        v: 1,
        role: "answer",
        sessionId: command.sessionId,
        fromDeviceId: command.originDeviceId,
        fromDisplayName: command.originDisplayName,
        familyId: command.familyId,
        toDeviceId: device.deviceId,
        sdp: command.sdp,
        ice: command.ice
      })
    } catch (err) {
      offerBusyUntil.delete(command.originDeviceId)
      console.warn(`[bmxt mesh] apply answer failed from ${command.originDeviceId}`, err)
      return
    }
    noteOfferEdgeLive(command.originDeviceId)
    deps.commandBus.discardState("pending-offer")
    await deps.commandBus.connect(command.originDeviceId)
    await rememberPeer(command.originDeviceId, decision.rememberName)
    await refreshSyncLinkStatusFromBus()
  }

  async function runRemesh(reason: string): Promise<void> {
    if (remeshRunning) {
      return
    }
    remeshRunning = true
    try {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 150)
      })
      const device = await loadOrCreateDeviceIdentity()
      const neighbors = await meshLive({
        snapshot: snapshot(device.deviceId),
        syncEnabled: isSyncMasterEnabled()
      })
      console.info(`[bmxt mesh] remesh (${reason}; neighbors=${neighbors.length})`)
      for (const neighbor of neighbors) {
        await announceToNeighbor(neighbor)
      }
      await refreshSyncLinkStatusFromBus()
    } finally {
      remeshRunning = false
    }
  }

  function scheduleRemesh(reason: string): void {
    if (remeshTimer !== null) {
      clearTimeout(remeshTimer)
    }
    remeshTimer = setTimeout(() => {
      remeshTimer = null
      runSafely("remesh", () => runRemesh(reason))
    }, REMESH_DEBOUNCE_MS)
  }

  globalRef.__bmxt_request_family_remesh__ = (reason: string) => {
    scheduleRemesh(reason)
  }

  async function onConnectedSetChanged(): Promise<void> {
    const device = await loadOrCreateDeviceIdentity()
    const change = await meshConnected({
      snapshot: snapshot(device.deviceId),
      lastKey: lastConnectedKey
    })
    if (!change.changed) {
      return
    }
    lastConnectedKey = change.key
    // EN: Brief delay so DataChannel is open before mesh_peers / mesh_signal.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 150)
    })
    for (const newbie of change.newcomers) {
      noteOfferEdgeLive(newbie)
    }
    for (const neighbor of change.announce) {
      await announceToNeighbor(neighbor)
    }
    if (change.remesh) {
      // EN: Peer drop — re-announce among survivors so missing edges can remesh.
      // JA: peer 脱落後、残存同士で再広告し欠け辺を張り直す。
      scheduleRemesh(`drop:${change.dropped.join(",")}`)
    }
    await refreshSyncLinkStatusFromBus()
  }

  function runSafely(label: string, task: () => Promise<void>): void {
    task().catch((err: unknown) => {
      console.warn(`[bmxt mesh] ${label} failed`, err)
    })
  }

  deps.commandBus.onCommand((command) => {
    if (command.type === "mesh_peers") {
      runSafely("mesh_peers", () => handleMeshPeers(command))
      return
    }
    if (command.type === "mesh_signal") {
      runSafely("mesh_signal", () => handleMeshSignal(command))
    }
  })

  deps.commandBus.subscribeStates(() => {
    runSafely("connected-set", () => onConnectedSetChanged())
  })
  runSafely("connected-set", () => onConnectedSetChanged())
}
