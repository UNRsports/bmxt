/**
 * EN: Sync service / Family mesh decisions (todo §38.K-5) over the product WASM. Rules are Rust
 *     (`bmxt_sync::mesh` / `service`, unit tests there); these tests pin the host wrappers and
 *     check that `auto-mesh.ts` acts on Rust's answers (offer, forward, drop).
 * JA: 同期サービス · Family メッシュの判断（todo §38.K-5）を製品 WASM で確かめる。規則は Rust
 *     （`bmxt_sync::mesh` / `service`、単体テストはそちら）。ここではホスト側の包みと、
 *     `auto-mesh.ts` が Rust の答え（offer · 転送 · 破棄）に従って動くことを確かめる。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  connectTarget,
  doorAnswer,
  doorHello,
  doorStart,
  inboundHandshake,
  meshAnnounce,
  meshConnected,
  meshOfferFailed,
  meshOfferStart,
  meshPeersPlan,
  meshSignalRoute,
  peerGate,
  reachableCandidates,
  sessionTargets,
  stageFailureGuidance,
  vaultReaction,
  type MeshSnapshotInput
} from "../../../../shared/lib/features/sync/decide/sync-decide.ts"
import { installAutoMesh } from "../../../../shared/lib/features/sync/mesh/auto-mesh.ts"
import { loadOrCreateDeviceIdentity } from "../../../../shared/lib/features/sync/device/device-identity.ts"
import { loadFamilyMembership } from "../../../../shared/lib/features/sync/device/family-membership.ts"
import type { CommandBusStabilizer } from "../../../../shared/lib/features/sync/stabilizers/command-bus.ts"
import type { DiscoveryStabilizer } from "../../../../shared/lib/features/sync/stabilizers/discovery.ts"
import type { PeerHostStabilizer } from "../../../../shared/lib/features/sync/stabilizers/peer-host.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"
import {
  createVault,
  ensureFamilyInVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { createFakeChromeStorage } from "../security/fake-chrome-storage.ts"

const fake = createFakeChromeStorage()

function snap(
  peers: Array<[string, string, boolean]>,
  busyUntil: Array<[string, number]> = []
): MeshSnapshotInput {
  return {
    selfDeviceId: "aaa",
    nowMs: 1_000,
    peers: peers.map(([deviceId, state, channelOpen]) => ({ deviceId, state, channelOpen })),
    busyUntil: busyUntil.map(([deviceId, untilMs]) => ({ deviceId, untilMs }))
  }
}

describe("sync decisions over the product WASM", () => {
  before(async () => {
    await ensureBmxtCoreForTests()
  })

  it("only the lexicographically smaller device offers; live / busy peers are skipped", async () => {
    const plan = await meshPeersPlan({
      snapshot: snap([["ccc", "connected", true]]),
      peers: [
        { deviceId: "bbb", displayName: "B" },
        { deviceId: "000", displayName: "Z" },
        { deviceId: "ccc", displayName: "C" }
      ],
      syncEnabled: true
    })
    assert.deepEqual(
      plan.offers.map((p) => p.deviceId),
      ["bbb"]
    )
    assert.deepEqual(
      plan.remember.map((p) => p.deviceId),
      ["bbb", "000", "ccc"]
    )
    const off = await meshPeersPlan({
      snapshot: snap([]),
      peers: [{ deviceId: "bbb", displayName: "B" }],
      syncEnabled: false
    })
    assert.deepEqual(off.offers, [])
  })

  it("announces live peers other than self, the neighbor and pending-offer", async () => {
    const peers = await meshAnnounce({
      snapshot: snap([
        ["n1", "connected", true],
        ["n2", "connected", true],
        ["n3", "connected", false],
        ["pending-offer", "connected", true]
      ]),
      neighborDeviceId: "n1"
    })
    assert.deepEqual(peers, ["n2"])
  })

  it("treats live and mid-handshake peers as busy, zombies as offerable", async () => {
    const base = { attempts: 0, syncEnabled: true, hasFamily: true }
    const live = await meshOfferStart({
      ...base,
      snapshot: snap([["bbb", "connected", true]]),
      remoteDeviceId: "bbb"
    })
    assert.equal(live.kind, "live")
    const zombie = await meshOfferStart({
      ...base,
      snapshot: snap([["bbb", "connected", false]]),
      remoteDeviceId: "bbb"
    })
    assert.equal(zombie.kind, "start")
    assert.equal(zombie.kind === "start" && zombie.closeFirst, true)
    const inFlight = await meshOfferStart({
      ...base,
      snapshot: snap([], [["bbb", 2_000]]),
      remoteDeviceId: "bbb"
    })
    assert.equal(inFlight.kind, "busy")
    const expired = await meshOfferStart({
      ...base,
      snapshot: snap([], [["bbb", 500]]),
      remoteDeviceId: "bbb"
    })
    assert.equal(expired.kind, "start")
    assert.deepEqual(expired.expired, ["bbb"])
  })

  it("allows directed-offer retries until the attempt budget is exhausted", async () => {
    assert.equal((await meshOfferFailed(0)).retry, true)
    assert.equal((await meshOfferFailed(2)).retry, true)
    assert.equal((await meshOfferFailed(3)).retry, false)
    const policy = await meshOfferFailed(4)
    assert.deepEqual(policy, { retry: false, delayMs: 5_000, maxAttempts: 3 })
  })

  it("reports connected-set changes with newcomers announced first", async () => {
    const first = await meshConnected({ snapshot: snap([["bbb", "connected", true]]), lastKey: "" })
    assert.deepEqual(first.announce, ["bbb"])
    const grown = await meshConnected({
      snapshot: snap([
        ["bbb", "connected", true],
        ["abc", "connected", true]
      ]),
      lastKey: first.key
    })
    assert.deepEqual(grown.announce, ["abc", "bbb"])
    const dropped = await meshConnected({ snapshot: snap([]), lastKey: grown.key })
    assert.equal(dropped.remesh, true)
    assert.deepEqual(dropped.dropped, ["abc", "bbb"])
  })

  it("routes mesh signals: forward, accept, drop", async () => {
    const signal = {
      targetDeviceId: "aaa-device",
      originDeviceId: "origin-device",
      originDisplayName: "Origin",
      familyId: "family-0001",
      role: "offer",
      sessionId: "session-0001",
      sdp: "v=0",
      ice: ["candidate:1"]
    }
    const self = { ...snap([["bbb-device", "connected", true]]), selfDeviceId: "aaa-device" }
    const args = { snapshot: self, familyId: "family-0001", syncEnabled: true, via: "relay-device" }
    assert.deepEqual(await meshSignalRoute({ ...args, signal }), {
      route: "accept_offer",
      rememberName: "Origin"
    })
    assert.deepEqual(
      await meshSignalRoute({ ...args, signal: { ...signal, targetDeviceId: "bbb-device" } }),
      { route: "forward" }
    )
    assert.deepEqual(
      await meshSignalRoute({ ...args, signal: { ...signal, familyId: "family-0002" } }),
      { route: "drop", reason: "family" }
    )
    assert.deepEqual(await meshSignalRoute({ ...args, signal: { ...signal, sdp: "" } }), {
      route: "drop",
      reason: "shape"
    })
  })

  it("decides connect targets and roles antisymmetrically", async () => {
    const roster = [{ deviceId: "bbb22222", displayName: "B" }]
    const ok = await connectTarget({ selfDeviceId: "aaa11111", target: " bbb22222 ", roster, known: [] })
    assert.deepEqual(ok, { kind: "ok", deviceId: "bbb22222", displayName: "B", role: "offer" })
    const back = await connectTarget({
      selfDeviceId: "bbb22222",
      target: "aaa11111",
      roster: [{ deviceId: "aaa11111", displayName: "A" }],
      known: []
    })
    assert.equal(back.kind === "ok" && back.role, "answer")
    assert.deepEqual(await connectTarget({ selfDeviceId: "aaa11111", target: "zzz", roster, known: [] }), {
      kind: "refuse",
      line: "sync.connect.unknownMember"
    })
    assert.deepEqual(await peerGate("connected"), { ready: true, wait: false })
    assert.deepEqual(await peerGate("failed"), { ready: false, detail: "not_connected:failed", wait: false })
    assert.deepEqual(await peerGate("signaling"), {
      ready: false,
      detail: "not_connected:signaling",
      wait: true
    })
  })

  it("checks inbound handshakes and picks the refusal line", async () => {
    const base = {
      expectedRole: "offer" as const,
      openFailure: null,
      replayed: false,
      plain: {
        role: "offer",
        familyId: "fam",
        toDeviceId: null,
        fromDeviceId: "peer",
        fromDisplayName: "Peer"
      },
      familyId: "fam",
      selfDeviceId: "me",
      prior: { peerDeviceId: "peer", peerDisplayName: "Chosen" }
    }
    assert.deepEqual(await inboundHandshake(base), { ok: true, peerDisplayName: "Chosen" })
    assert.deepEqual(await inboundHandshake({ ...base, expectedRole: "answer" }), {
      ok: false,
      line: "sync.rtc.invalidCode"
    })
    assert.deepEqual(await inboundHandshake({ ...base, openFailure: "expired", plain: null }), {
      ok: false,
      line: "sync.rtc.expiredCode"
    })
    assert.deepEqual(await inboundHandshake({ ...base, replayed: true }), {
      ok: false,
      line: "sync.rtc.replayedCode"
    })
    assert.equal(await stageFailureGuidance("legacy_invite"), "legacyInvite")
  })

  it("walks the door checks and vault reactions", async () => {
    assert.deepEqual(await doorStart({ syncEnabled: false, hasFamily: true }), {
      kind: "refuse",
      line: "sync.door.syncOff"
    })
    const hello = { envelopePresent: true, envelopeVersion: 2, selfDeviceId: "me" }
    assert.deepEqual(await doorHello({ ...hello, opened: null }), { kind: "unseal" })
    assert.deepEqual(await doorHello({ ...hello, envelopeVersion: 1, opened: null }), {
      kind: "refuse",
      line: "sync.door.legacy"
    })
    assert.deepEqual(await doorHello({ ...hello, opened: { ok: true, deviceId: "cli" } }), {
      kind: "ok"
    })
    assert.equal(await doorAnswer(403), "ignored")
    assert.equal(await doorAnswer(502), "failed")
    assert.deepEqual(
      await vaultReaction({
        last: true,
        status: { kind: "locked", familyId: "fam" },
        syncEnabled: true
      }),
      { last: false, action: "disconnect" }
    )
    assert.deepEqual(
      await vaultReaction({
        last: false,
        status: { kind: "unlocked", familyId: "fam", approvalExpiresAtMs: null },
        syncEnabled: true
      }),
      { last: true, action: "reconnect" }
    )
  })

  it("selects session targets and reachable candidates", async () => {
    const targets = await sessionTargets({
      selfDeviceId: "me",
      bound: ["a", "me"],
      rows: [
        { deviceId: "b", state: "queued" },
        { deviceId: "c", state: "connected" },
        { deviceId: "pending-offer", state: "signaling" }
      ]
    })
    assert.deepEqual(targets.refresh, ["a", "b", "c"])
    assert.deepEqual(targets.connected, ["c"])
    assert.deepEqual(targets.disconnect, ["b", "c", "a"])
    assert.deepEqual(targets.sweep, ["a"])
    const candidates = await reachableCandidates({
      selfDeviceId: "me",
      roster: [{ deviceId: "a", displayName: "A" }],
      known: [{ deviceId: "b", displayName: "B" }],
      bound: ["c"]
    })
    assert.deepEqual(
      candidates.map((p) => p.displayName),
      ["A", "B", "c"]
    )
  })

  it("throws on input Rust cannot read (fail closed)", async () => {
    await assert.rejects(() => meshOfferFailed(-1))
  })
})

type Sent = { to: string; command: SyncBusCommand }

describe("auto-mesh acts on Rust's answers", () => {
  const sent: Sent[] = []
  const offers: string[] = []
  const closed: string[] = []
  const states = new Map<string, { state: string; channelOpen: boolean }>()
  let onCommand: ((command: SyncBusCommand) => void) | null = null

  before(async () => {
    await ensureBmxtCoreForTests()
    fake.install()
    assert.deepEqual(await createVault("correct horse battery"), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const peerHost = {
      listBoundRemoteDeviceIds: () => [...states.keys()],
      getConnectionState: (id: string) => states.get(id)?.state ?? "new",
      isChannelOpen: (id: string) => states.get(id)?.channelOpen === true,
      sendCommand: async (to: string, command: SyncBusCommand) => {
        sent.push({ to, command })
        return true
      },
      createDirectedOfferHandshake: async (remote: string) => {
        offers.push(remote)
        return { sessionId: "session-0001", sdp: "v=0", ice: ["candidate:1"] }
      },
      closeSession: async (remote: string) => {
        closed.push(remote)
        states.delete(remote)
      }
    }
    const commandBus = {
      onCommand: (listener: (command: SyncBusCommand) => void) => {
        onCommand = listener
        return () => {}
      },
      subscribeStates: () => () => {},
      discardState: () => {},
      connect: async () => "connected",
      listStates: () => []
    }
    const discovery = {
      listKnown: async () => [],
      rememberManual: async () => {}
    }
    installAutoMesh({
      peerHost: peerHost as unknown as PeerHostStabilizer,
      commandBus: commandBus as unknown as CommandBusStabilizer,
      discovery: discovery as unknown as DiscoveryStabilizer
    })
  })

  after(() => {
    fake.restore()
  })

  async function settle(): Promise<void> {
    for (let i = 0; i < 50; i += 1) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5)
      })
    }
  }

  it("offers toward an announced peer it should offer to, relayed by the introducer", async () => {
    const device = await loadOrCreateDeviceIdentity()
    const membership = await loadFamilyMembership()
    assert.notEqual(membership, null)
    states.set("relay-device", { state: "connected", channelOpen: true })
    onCommand?.({
      type: "mesh_peers",
      id: "m1",
      from: "relay-device",
      peers: [
        { deviceId: "~~~~-peer-high", displayName: "High" },
        { deviceId: "!!!!-peer-low", displayName: "Low" },
        { deviceId: device.deviceId, displayName: "Me" }
      ]
    })
    await settle()
    assert.deepEqual(offers, ["~~~~-peer-high"])
    const signal = sent.find((s) => s.command.type === "mesh_signal")
    assert.equal(signal?.to, "relay-device")
    assert.equal(
      signal?.command.type === "mesh_signal" && signal.command.targetDeviceId,
      "~~~~-peer-high"
    )
  })

  it("forwards a signal for a live neighbor and drops one from another Family", async () => {
    const membership = await loadFamilyMembership()
    const familyId = membership === null ? "" : membership.familyId
    states.set("target-device", { state: "connected", channelOpen: true })
    sent.length = 0
    const signal: SyncBusCommand = {
      type: "mesh_signal",
      id: "s1",
      from: "relay-device",
      targetDeviceId: "target-device",
      originDeviceId: "origin-device",
      originDisplayName: "Origin",
      familyId,
      role: "offer",
      sessionId: "session-0002",
      sdp: "v=0",
      ice: []
    }
    onCommand?.(signal)
    onCommand?.({ ...signal, id: "s2", familyId: "other-family-id" })
    await settle()
    assert.equal(sent.length, 1)
    assert.equal(sent[0]?.to, "target-device")
    assert.equal(sent[0]?.command.type === "mesh_signal" && sent[0].command.id !== "s1", true)
  })
})
