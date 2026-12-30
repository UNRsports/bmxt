import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmRun, wasmSnapshotRemote } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import type { HostEffect } from "../../../../shared/lib/features/dispatch/effect-types.ts"
import { hostEffectRequiresPromptWebRtc } from "../../../../shared/lib/features/dispatch/prompt-webrtc-effects.ts"
import { utf8ByteLength } from "../../../../shared/lib/features/format/utf8-text.ts"
import { snapshotTextLines } from "../../../../shared/lib/features/snapshot/snapshot-outcome.ts"
import { packSnapshotQueryChunks, snapshotWireText } from "../../../../shared/lib/features/snapshot/snapshot-remote-wire.ts"
import { isSnapshotSelectorCandidates } from "../../../../shared/lib/features/snapshot/snapshot-watch-message.ts"
import { parseSyncBusCommandValue } from "../../../../shared/lib/features/sync/wire/parse-bus-command.ts"
import {
  SNAPSHOT_QUERY_CHUNK_BYTES,
  SYNC_BUS_MESSAGE_META,
  WIRE_SOFT_CAP_BYTES
} from "../../../../shared/lib/features/sync/wire/wire.gen.ts"

function onlyEffect(line: string): HostEffect {
  const bundle = JSON.parse(wasmRun(line, "en")) as { effects: HostEffect[] }
  assert.equal(bundle.effects.length, 1, line)
  return bundle.effects[0]!
}

describe("remote snapshot", () => {
  it("routes --device snapshot effects to the prompt window", () => {
    ensureBmxtCoreForTests()
    assert.equal(hostEffectRequiresPromptWebRtc(onlyEffect("snapshot -watch 3")), false)
    assert.equal(hostEffectRequiresPromptWebRtc(onlyEffect("snapshot -watch 3 --device peer1")), true)
    assert.equal(hostEffectRequiresPromptWebRtc(onlyEffect("snapshot -read --path a.md --device peer1")), true)
    assert.equal(hostEffectRequiresPromptWebRtc(onlyEffect("snapshot -scan 3 --down --device peer1")), true)
  })

  it("classifies queries as reads and changes as mutations", () => {
    assert.equal(SYNC_BUS_MESSAGE_META.snapshot_query.policyClass, "read")
    assert.equal(SYNC_BUS_MESSAGE_META.snapshot_ops.policyClass, "mutate")
  })

  it("revalidates wire ops in Rust", () => {
    ensureBmxtCoreForTests()
    const ok = JSON.parse(
      wasmSnapshotRemote(JSON.stringify({ type: "snapshot_ops", op: { kind: "watch", tabId: 4, rule: "" } }))
    ) as { ok: boolean; effect: HostEffect }
    assert.equal(ok.ok, true)
    assert.deepEqual(ok.effect, {
      kind: "snapshot_ops",
      op: "watch",
      tab_id: 4,
      url: "",
      rule: "",
      rule_json: "",
      device_id: ""
    })
    const bad = JSON.parse(
      wasmSnapshotRemote(JSON.stringify({ type: "snapshot_query", op: { kind: "read", path: "/etc/passwd" } }))
    ) as { ok: boolean }
    assert.equal(bad.ok, false)
    const scan = JSON.parse(
      wasmSnapshotRemote(
        JSON.stringify({ type: "snapshot_ops", op: { kind: "scan", tabId: 4, direction: "down", maxSteps: 0 } })
      )
    ) as { ok: boolean; effect: HostEffect }
    assert.equal(scan.ok, true)
    assert.equal(scan.effect.kind, "snapshot_ops")
    if (scan.effect.kind === "snapshot_ops") {
      assert.equal(scan.effect.op, "scan")
      assert.equal(scan.effect.tab_id, 4)
      assert.equal(scan.effect.url, "down")
      assert.equal(scan.effect.rule, "0")
    }
    const badScan = JSON.parse(
      wasmSnapshotRemote(JSON.stringify({ type: "snapshot_ops", op: { kind: "scan", tabId: 4, direction: "side" } }))
    ) as { ok: boolean }
    assert.equal(badScan.ok, false)
  })

  it("splits large bodies into valid wire chunks", () => {
    const body = "\"引用\"\n".repeat(20_000)
    const chunks = packSnapshotQueryChunks(body)
    assert.ok(chunks.length > 1)
    assert.equal(chunks.map((chunk) => chunk.text).join(""), body)
    assert.equal(chunks.at(-1)?.eof, true)
    for (const chunk of chunks) {
      assert.ok(utf8ByteLength(chunk.text) <= SNAPSHOT_QUERY_CHUNK_BYTES)
      const message = { type: "snapshot_query_chunk", id: "c", replyTo: "r", from: "d", ok: true, detail: null, ...chunk }
      assert.equal(parseSyncBusCommandValue(message).ok, true)
      assert.ok(utf8ByteLength(JSON.stringify(message)) <= WIRE_SOFT_CAP_BYTES)
    }
  })

  it("drops control characters and keeps blank lines", () => {
    assert.equal(snapshotWireText("a\u0001\tb\nc", 100), "a\tb\nc")
    assert.deepEqual(snapshotTextLines("a\n\nb\n"), ["a", "", "b"])
  })

  it("validates selector candidates from the page", () => {
    const good = { url: "https://example.com/", candidates: [{ selector: "main", bytes: 10, sample: "x" }] }
    assert.equal(isSnapshotSelectorCandidates(good), true)
    const bad = { url: "https://example.com/", candidates: [{ selector: "a{}", bytes: 10, sample: "x" }] }
    assert.equal(isSnapshotSelectorCandidates(bad), false)
  })
})
