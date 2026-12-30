/**
 * EN: §35.S2 (P5) — processing a received command never emits a new command to a third party.
 *     The receive path may only (a) reply to the sender, (b) broadcast `tabs_changed`, or
 *     (c) send `hold_notice` to the sender via the gate. Structural checks over the source keep
 *     this property from regressing silently.
 * JA: §35.S2（P5）— 受信した命令の処理から第三者へ新しい命令を送らないことを固定する。
 */

import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..")
const busPath = join(root, "shared/lib/features/sync/adapters/webrtc-command-bus.ts")
const busSource = readFileSync(busPath, "utf8")

function sliceBetween(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker)
  assert.ok(start >= 0, `missing ${startMarker}`)
  const end = source.indexOf(endMarker, start)
  assert.ok(end > start, `missing ${endMarker}`)
  return source.slice(start, end)
}

const receivePath = sliceBetween(
  busSource,
  "async function handleIncoming(",
  "function failWaiter("
)

const SEND_HELPERS = [
  "replyTo",
  "sendOrQueueReply",
  "replySearchChunk",
  "replyDomChunk",
  "replyTabCaptureChunk"
]

describe("receive path is non-transitive (§35.S2)", () => {
  it("never calls the transport directly", () => {
    assert.ok(!/peerHost\.sendCommand\(/.test(receivePath), "receive path must not call peerHost.sendCommand")
    assert.ok(!/commandQueue\.enqueue\(/.test(receivePath), "receive path must not enqueue commands")
  })

  it("addresses every reply to the original sender", () => {
    for (const helper of SEND_HELPERS) {
      const re = new RegExp(`\\b${helper}\\(\\s*([^,]+),`, "g")
      for (const match of receivePath.matchAll(re)) {
        const target = (match[1] ?? "").trim()
        assert.ok(
          target === "command.from",
          `${helper}(${target}, …) in the receive path must target command.from`
        )
      }
    }
  })

  it("only broadcasts tabs_changed and never calls the public send API", () => {
    const publicSends = [
      "openTabs(",
      "tabsOps(",
      "bookmarksOps(",
      "importBookmarks(",
      "navControl(",
      "domList(",
      "tabCapture(",
      "searchQuery(",
      "listTabs(",
      "snapshotQuery(",
      "snapshotOps("
    ]
    for (const name of publicSends) {
      assert.ok(!receivePath.includes(`.${name}`), `receive path must not call .${name}`)
    }
  })

  it("tabs_changed only notifies local listeners", () => {
    const branch = sliceBetween(
      receivePath,
      'command.type === "tabs_changed"',
      "await commandFanout.dispatch(command)"
    )
    assert.ok(branch.includes("notifyTabsChanged("))
    for (const helper of [...SEND_HELPERS, "announceTabsChanged", "peerHost."]) {
      assert.ok(!branch.includes(helper), `tabs_changed branch must not call ${helper}`)
    }
  })

  it("the only tabs_changed subscriber just schedules a local refresh", () => {
    const src = readFileSync(join(root, "shared/lib/features/tabs/use-tab-picker-family-sync.ts"), "utf8")
    const body = sliceBetween(src, "subscribeTabsChanged(", "}, [enabled")
    assert.ok(body.includes("scheduleRefresh()"))
    assert.ok(!/sendCommand|openTabs|tabsOps|navControl|bookmarksOps/.test(body))
  })

  it("remote apply handlers never import the command bus or sync service", () => {
    const busDir = join(root, "shared/lib/features/sync/bus")
    const handlers = readdirSync(busDir).filter(
      (name) => name.startsWith("apply-remote-") || name.startsWith("remote-")
    )
    assert.ok(handlers.length >= 6, "expected the remote apply handler set")
    const forbidden = /from\s+"[^"]*(webrtc-command-bus|sync-service|peer-host|stabilizers\/command-bus)[^"]*"/
    for (const name of handlers) {
      const src = readFileSync(join(busDir, name), "utf8")
      assert.ok(!forbidden.test(src), `${name} must not import a send path`)
    }
  })
})
