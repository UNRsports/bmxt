/** EN: Host side of prompt session grants and the activity log (todo §49). */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmLogLevelVisible, wasmSecurityHoldPromptStep } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import { encodeLogLine } from "../../../../shared/lib/features/command-line/command-output.ts"
import {
  activityLine,
  createActivityHub,
  hasOnlyActivityLines,
  routeActivityLine,
  type ActivityEntry
} from "../../../../shared/lib/features/security/activity/activity-log.ts"
import {
  decodeHoldPromptReply,
  holdPromptContextJson,
  holdPromptEventJson,
  type HoldPromptReply
} from "../../../../shared/lib/features/security/hold-picker/hold-prompt.ts"
import type { HeldRequestView } from "../../../../shared/lib/features/security/hold/held-view.ts"
import {
  createSessionGrantStore,
  markGrantedPeers
} from "../../../../shared/lib/features/security/hold/session-grant-view.ts"
import { formatMessage } from "../../../../shared/lib/features/setting/i18n/format-message.ts"

const NOW = 1_700_000_000_000
const catalog = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../../shared/lib/features/setting/i18n/namespaces/security.json"),
    "utf8"
  )
) as Record<string, { en: string; ja: string }>

function translator(locale: "en" | "ja") {
  return (key: string, vars: Record<string, string>): string | null => {
    const entry = catalog[key]
    return entry === undefined ? null : formatMessage(entry[locale], vars)
  }
}

describe("prompt session grant host (todo §49)", () => {
  before(() => {
    ensureBmxtCoreForTests()
  })

  it("passes the offer to Rust and decodes the chosen grant", () => {
    const hold: HeldRequestView = {
      holdId: "h1",
      from: "peer-a",
      senderLabel: "CLI",
      senderKind: "unknown",
      offersWindowGrant: false,
      offersPromptSession: true,
      reason: null,
      summary: { requestType: "open_tabs", opKind: null, fields: [], hiddenFieldCount: 0 },
      confirmCode: "K7PF",
      createdAtMs: NOW - 5_000,
      expiresAtMs: NOW + 60_000,
      paused: false
    }
    const context = holdPromptContextJson([hold], "h1", NOW + 60_000)
    const step = (state: string, text: string): HoldPromptReply => {
      const raw = wasmSecurityHoldPromptStep(state, holdPromptEventJson({ kind: "line", text }), context, NOW)
      const reply = decodeHoldPromptReply(raw)
      assert.ok(reply !== null)
      return reply
    }
    const asked = step(step("", "approve").state, "K7PF")
    assert.equal(asked.ask, "security.holdPrompt.ask.sessionGrant")
    assert.deepEqual(step(asked.state, "1").action, { kind: "approve", holdId: "h1", confirm: "K7PF", grant: null })
    assert.deepEqual(step(asked.state, "2").action, {
      kind: "approve",
      holdId: "h1",
      confirm: "K7PF",
      grant: "prompt_session"
    })
  })

  it("keeps Rust's grant list and frame flag, notifying only on change", () => {
    const store = createSessionGrantStore()
    let calls = 0
    store.subscribe(() => {
      calls += 1
    })
    store.publish([{ deviceId: "peer-a", displayName: "CLI" }, { nope: 1 }], true)
    store.publish([{ deviceId: "peer-a", displayName: "CLI" }], true)
    assert.equal(calls, 1)
    assert.deepEqual(store.get(), { grants: [{ deviceId: "peer-a", label: "CLI (peer-a)" }], watch: true })
    store.publish([], false)
    assert.equal(store.get().watch, false)
  })

  it("marks granted peers", () => {
    const peers = [
      { deviceId: "a", displayName: "cli" },
      { deviceId: "b", displayName: "desk" }
    ]
    const mark = (name: string): string => formatMessage(catalog["security.window.peerMark"]!.en, { name })
    assert.deepEqual(markGrantedPeers(peers, new Set(["a"]), mark), { names: ["*cli", "desk"], anyGranted: true })
    assert.deepEqual(markGrantedPeers(peers, new Set(), mark), { names: ["cli", "desk"], anyGranted: false })
  })

  it("delivers and formats activity entries", () => {
    const hub = createActivityHub()
    const raw = {
      key: "security.activity.autoPassed",
      level: "info",
      from: "peer-a",
      displayName: "CLI",
      params: { request: "open_tabs", detail: " urls[0]=x" },
      failed: false
    }
    hub.publish(raw)
    hub.publish({ key: 1 })
    const seen: ActivityEntry[] = []
    const stop = hub.subscribe((entry) => seen.push(entry))
    hub.publish({ ...raw, key: "security.activity.resultFailed", displayName: null, failed: true })
    stop()
    assert.equal(seen.length, 2)
    assert.equal(seen[1]!.sender, "CLI (peer-a)", "replies reuse the known name")
    const line = activityLine(seen[0]!, translator("en"))
    assert.equal(line, "[sync] auto-approved CLI (peer-a): open_tabs urls[0]=x")
    assert.equal(activityLine({ ...seen[0]!, key: "nope" }, translator("en")), null)
    assert.equal(hasOnlyActivityLines([line!, encodeLogLine(line!, "stderr")]), true)
    assert.equal(hasOnlyActivityLines([line!, "> help"]), false)

    for (const key of Object.keys(catalog).filter((k) => k.startsWith("security.activity."))) {
      for (const locale of ["en", "ja"] as const) {
        assert.doesNotMatch(activityLine({ ...seen[0]!, key }, translator(locale))!, /[{}]/)
      }
    }
  })

  it("archives entries below the log level without showing them", () => {
    const shown: string[] = []
    const archived: string[] = []
    const entry: ActivityEntry = {
      key: "security.activity.received",
      level: "trace",
      sender: "CLI",
      request: "ack",
      detail: "",
      failed: false
    }
    const route = (level: string, threshold: string, failed = false): void => {
      routeActivityLine(
        { ...entry, level, failed },
        level,
        threshold,
        wasmLogLevelVisible,
        (lines, channel) => shown.push(`${channel}:${lines[0]}`),
        (lines, channel) => archived.push(`${channel}:${lines[0]}`)
      )
    }
    route("trace", "info")
    route("debug", "info")
    route("info", "info")
    route("warn", "info", true)
    route("trace", "trace")
    route("info", "warn")
    assert.deepEqual(shown, ["stdout:info", "stderr:warn", "stdout:trace"])
    assert.deepEqual(archived, ["stdout:trace", "stdout:debug", "stdout:info"])
  })
})
