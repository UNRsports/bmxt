/**
 * EN: Guard the mesh + peer-compat onCommand coexistence contract (8be004e regression).
 * JA: mesh と peer-compat の onCommand 共存契約を守る（8be004e 回帰防止）。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { createCommandHandlerFanout } from "../../../../shared/lib/features/sync/bus/command-handler-fanout.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

describe("sync bus subscriber contract", () => {
  it("wires installAutoMesh before installPeerCompat in createSyncService", () => {
    const source = readFileSync(
      join(root, "shared/lib/features/sync/facade/sync-service.ts"),
      "utf8"
    )
    const meshAt = source.indexOf("installAutoMesh({")
    const compatAt = source.indexOf("installPeerCompat({")
    assert.ok(meshAt >= 0, "installAutoMesh must be called")
    assert.ok(compatAt >= 0, "installPeerCompat must be called")
    assert.ok(
      meshAt < compatAt,
      "installAutoMesh must run before installPeerCompat (registration order)"
    )
  })

  it("command bus uses fan-out helpers instead of a single replaceable handler", () => {
    const source = readFileSync(
      join(root, "shared/lib/features/sync/adapters/webrtc-command-bus.ts"),
      "utf8"
    )
    assert.match(source, /createCommandHandlerFanout/)
    assert.match(source, /commandFanout\.dispatch/)
    assert.doesNotMatch(
      source,
      /let commandHandler:\s*\(\(command: SyncBusCommand\) => void \| Promise<void>\) \| null/
    )
    assert.doesNotMatch(source, /commandHandler\s*=\s*handler/)
  })

  it("mesh-like and compat-like subscribers both see inbound traffic", async () => {
    const fanout = createCommandHandlerFanout()
    const meshSeen: string[] = []
    const compatSeen: string[] = []

    // EN: Mimic installAutoMesh then installPeerCompat registration order.
    fanout.onCommand((command) => {
      if (command.type === "mesh_peers" || command.type === "mesh_signal") {
        meshSeen.push(command.type)
      }
    })
    fanout.onCommand((command) => {
      if (command.type !== "peer_announce") {
        return
      }
      compatSeen.push(command.type)
    })

    const meshPeers: SyncBusCommand = {
      type: "mesh_peers",
      id: "m1",
      from: "introducerDevice01",
      peers: [{ deviceId: "siblingDevice0001", displayName: "sib" }]
    }
    const meshSignal: SyncBusCommand = {
      type: "mesh_signal",
      id: "s1",
      from: "introducerDevice01",
      targetDeviceId: "siblingDevice0001",
      originDeviceId: "originDevice000001",
      originDisplayName: "origin",
      familyId: "familyId0000000001",
      role: "offer",
      sessionId: "sessionId00000001",
      sdp: "v=0",
      ice: []
    }
    const announce: SyncBusCommand = {
      type: "peer_announce",
      id: "a1",
      from: "introducerDevice01",
      wireProtocol: 1,
      productVersion: "0.3.4",
      features: ["mesh_peers"]
    }

    await fanout.dispatch(meshPeers)
    await fanout.dispatch(meshSignal)
    await fanout.dispatch(announce)

    assert.deepEqual(meshSeen, ["mesh_peers", "mesh_signal"])
    assert.deepEqual(compatSeen, ["peer_announce"])
  })
})
