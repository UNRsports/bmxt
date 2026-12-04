/**
 * EN: Unit tests for live-mesh / busy-mesh predicates.
 * JA: 生存メッシュ／busy 判定のユニットテスト。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  isBusyMeshPeer,
  isLiveMeshPeer
} from "../../../../shared/lib/features/sync/mesh/mesh-live.ts"

describe("isLiveMeshPeer", () => {
  it("requires connected PC and open DataChannel", () => {
    assert.equal(
      isLiveMeshPeer({ connectionState: "connected", channelOpen: true }),
      true
    )
    assert.equal(
      isLiveMeshPeer({ connectionState: "connected", channelOpen: false }),
      false
    )
    assert.equal(
      isLiveMeshPeer({ connectionState: "connecting", channelOpen: true }),
      false
    )
    assert.equal(
      isLiveMeshPeer({ connectionState: "failed", channelOpen: false }),
      false
    )
  })
})

describe("isBusyMeshPeer", () => {
  it("treats live peers and mid-handshake as busy", () => {
    assert.equal(
      isBusyMeshPeer({ connectionState: "connected", channelOpen: true }),
      true
    )
    assert.equal(
      isBusyMeshPeer({ connectionState: "connecting", channelOpen: false }),
      true
    )
    assert.equal(
      isBusyMeshPeer({ connectionState: "checking", channelOpen: false }),
      true
    )
  })

  it("does not treat zombie connected-without-channel as busy for remesh offers", () => {
    assert.equal(
      isBusyMeshPeer({ connectionState: "connected", channelOpen: false }),
      false
    )
    assert.equal(
      isBusyMeshPeer({ connectionState: "failed", channelOpen: false }),
      false
    )
    assert.equal(
      isBusyMeshPeer({ connectionState: "disconnected", channelOpen: false }),
      false
    )
  })
})
