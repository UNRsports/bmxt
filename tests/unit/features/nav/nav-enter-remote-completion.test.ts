import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildNavEnterRemoteTabCandidates,
  navEnterRemoteCompletionZone,
  peerOffersRemoteNav
} from "../../../../shared/lib/features/nav/nav-enter-remote-completion.ts"

function zoneAtEnd(line: string) {
  return navEnterRemoteCompletionZone(line, line.length)
}

describe("navEnterRemoteCompletionZone", () => {
  it("leaves the first option slot to WASM complete", () => {
    assert.equal(zoneAtEnd("nav -enter "), null)
    assert.equal(zoneAtEnd("nav -enter --de"), null)
  })

  it("offers peers on the --device value slot", () => {
    const zone = zoneAtEnd("nav -enter --device ")
    assert.ok(zone)
    assert.equal(zone!.kind, "device")
    assert.equal(zone!.prefix, "")
    assert.equal(zone!.tokenStart, "nav -enter --device ".length)
  })

  it("keeps the partial device id as prefix", () => {
    const zone = zoneAtEnd("nav -enter --device fire")
    assert.ok(zone)
    assert.equal(zone!.kind, "device")
    assert.equal(zone!.prefix, "fire")
    assert.equal(zone!.tokenEnd, "nav -enter --device fire".length)
  })

  it("offers --tab after a complete --device pair", () => {
    const zone = zoneAtEnd("nav -enter --device fx01 ")
    assert.ok(zone)
    assert.equal(zone!.kind, "flag")
    assert.deepEqual(zone!.kind === "flag" ? zone!.flags : [], ["--tab"])
  })

  it("offers tabs of the chosen peer on the --tab value slot", () => {
    const zone = zoneAtEnd("nav -enter --device fx01 --tab ")
    assert.ok(zone)
    assert.equal(zone!.kind, "tab")
    assert.equal(zone!.kind === "tab" ? zone!.deviceId : "", "fx01")
  })

  it("needs a device before listing tabs when --tab comes first", () => {
    assert.equal(zoneAtEnd("nav -enter --tab "), null)
    const zone = zoneAtEnd("nav -enter --tab 5 ")
    assert.ok(zone)
    assert.equal(zone!.kind, "flag")
    assert.deepEqual(zone!.kind === "flag" ? zone!.flags : [], ["--device"])
  })

  it("closes once both pairs are filled", () => {
    assert.equal(zoneAtEnd("nav -enter --device fx01 --tab 5 "), null)
  })

  it("ignores other nav subcommands and unknown flags", () => {
    assert.equal(zoneAtEnd("nav -click --device "), null)
    assert.equal(zoneAtEnd("nav -enter --foo "), null)
    assert.equal(zoneAtEnd("nav -enter --device a --device "), null)
  })

  it("works inside a compound segment", () => {
    const line = "tab -list && nav -enter --device "
    const zone = zoneAtEnd(line)
    assert.ok(zone)
    assert.equal(zone!.kind, "device")
    assert.equal(zone!.tokenStart, line.length)
  })
})

describe("peerOffersRemoteNav", () => {
  it("hides peers that advertise capabilities without nav_remote_accept", () => {
    const base = { wireProtocol: 1, productVersion: null, features: [] }
    assert.equal(peerOffersRemoteNav({ ...base, capabilities: [] }), false)
    assert.equal(peerOffersRemoteNav({ ...base, capabilities: ["nav_remote_accept"] }), true)
  })

  it("keeps peers whose capabilities are unknown", () => {
    assert.equal(peerOffersRemoteNav(null), true)
    assert.equal(
      peerOffersRemoteNav({ wireProtocol: null, productVersion: null, features: null }),
      true
    )
  })
})

describe("buildNavEnterRemoteTabCandidates", () => {
  const rows = [
    { tabId: 11, title: "Docs", url: "https://example.com/docs" },
    { tabId: 12, title: "Settings", url: "about:preferences" },
    { tabId: 13, title: "", url: null }
  ]

  it("drops non-https tabs and keeps rows with unknown URL", () => {
    const cands = buildNavEnterRemoteTabCandidates(rows, "")
    assert.deepEqual(
      cands.map((c) => c.insertToken),
      ["11", "13"]
    )
    assert.equal(cands[1]!.title, "13")
  })

  it("filters by title, url, or id", () => {
    assert.deepEqual(
      buildNavEnterRemoteTabCandidates(rows, "doc").map((c) => c.insertToken),
      ["11"]
    )
    assert.deepEqual(
      buildNavEnterRemoteTabCandidates(rows, "13").map((c) => c.insertToken),
      ["13"]
    )
  })
})
