/**
 * EN: commandBus.onCommand must fan-out (auto-mesh + peer-compat coexistence).
 * JA: commandBus.onCommand は fan-out 必須（auto-mesh と peer-compat の共存）。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createCommandHandlerFanout } from "../../../../shared/lib/features/sync/bus/command-handler-fanout.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"

const meshPeers: SyncBusCommand = {
  type: "mesh_peers",
  id: "m1",
  from: "introducerDevice01",
  peers: [{ deviceId: "siblingDevice0001", displayName: "sibling" }]
}

const peerAnnounce: SyncBusCommand = {
  type: "peer_announce",
  id: "a1",
  from: "introducerDevice01",
  wireProtocol: 1,
  productVersion: "0.3.4",
  features: ["mesh_peers"]
}

describe("commandHandlerFanout", () => {
  it("delivers the same inbound command to every subscriber", async () => {
    const fanout = createCommandHandlerFanout()
    const seen: string[] = []

    fanout.onCommand((command) => {
      if (command.type === "mesh_peers") {
        seen.push("mesh")
      }
    })
    // EN: Second subscriber mimics installPeerCompat after installAutoMesh.
    fanout.onCommand((command) => {
      if (command.type === "mesh_peers") {
        seen.push("compat-slot")
      }
      if (command.type === "peer_announce") {
        seen.push("announce")
      }
    })

    await fanout.dispatch(meshPeers)
    await fanout.dispatch(peerAnnounce)

    assert.deepEqual(seen, ["mesh", "compat-slot", "announce"])
  })

  it("unsubscribe stops further delivery to that handler only", async () => {
    const fanout = createCommandHandlerFanout()
    let a = 0
    let b = 0
    const offA = fanout.onCommand(() => {
      a += 1
    })
    fanout.onCommand(() => {
      b += 1
    })

    await fanout.dispatch(meshPeers)
    offA()
    await fanout.dispatch(meshPeers)

    assert.equal(a, 1)
    assert.equal(b, 2)
  })
})
