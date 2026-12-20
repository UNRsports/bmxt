/**
 * EN: Receiver gate — hold → click → exact command runs; deny / expire / reject replies;
 *     CLI senders never get a window grant.
 * JA: 受信側 gate — 保留 → クリック → 表示どおりの命令を実行。拒否 · 失効 · 受付不可の応答。
 */

import assert from "node:assert/strict"
import { afterEach, before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  createSecurityGate,
  type SecurityGate
} from "../../../../shared/lib/features/security/gate/gate.ts"
import { createHoldStore, type HoldStore } from "../../../../shared/lib/features/security/hold/hold-store.ts"
import type {
  SecurityPolicyState,
  SecuritySenderKind
} from "../../../../shared/lib/features/security/policy/policy-glue.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"
import { SECURITY_HOLD_TTL_MS } from "../../../../shared/lib/features/sync/wire/wire.gen.ts"

type Sent = { to: string; command: SyncBusCommand }

type Harness = {
  gate: SecurityGate
  store: HoldStore
  replies: Sent[]
  notices: Sent[]
  executed: SyncBusCommand[]
  savedGrants: { deviceId: string; expiresAtMs: number | null }[]
  clock: { now: number }
}

const gates: SecurityGate[] = []

function harness(kind: SecuritySenderKind, state?: Partial<SecurityPolicyState>): Harness {
  const store = createHoldStore()
  const replies: Sent[] = []
  const notices: Sent[] = []
  const executed: SyncBusCommand[] = []
  const savedGrants: { deviceId: string; expiresAtMs: number | null }[] = []
  const clock = { now: 1_000 }
  const gate = createSecurityGate({
    store,
    selfId: async () => "self-device",
    reply: async (to, command) => {
      replies.push({ to, command })
    },
    notify: async (to, command) => {
      notices.push({ to, command })
    },
    senderInfo: async (deviceId) => ({ kind, label: deviceId }),
    loadState: async () => ({
      remoteNavAccept: true,
      peerGrants: [],
      windowGrants: [],
      ...state
    }),
    saveWindowGrant: async (deviceId, expiresAtMs) => {
      savedGrants.push({ deviceId, expiresAtMs })
    },
    now: () => clock.now
  })
  gates.push(gate)
  return { gate, store, replies, notices, executed, savedGrants, clock }
}

function openTabs(id: string, extra: Record<string, unknown> = {}): SyncBusCommand {
  return {
    type: "open_tabs",
    id,
    from: "peer-a",
    urls: ["https://example.com/"],
    groupTitle: null,
    windowId: null,
    ...extra
  } as SyncBusCommand
}

describe("security gate", () => {
  before(() => {
    ensureBmxtCoreForTests()
  })

  afterEach(() => {
    for (const gate of gates.splice(0)) {
      gate.dispose()
    }
  })

  it("runs reads and non-requests immediately", async () => {
    const h = harness("cli")
    const ping: SyncBusCommand = { type: "ping", id: "p1", from: "peer-a", at: 1 }
    assert.equal(await h.gate.admit(ping, async () => {}), "run")
    const notice: SyncBusCommand = {
      type: "hold_notice",
      id: "n1",
      from: "peer-a",
      holdFor: "x",
      requestType: "open_tabs",
      state: "held"
    }
    assert.equal(await h.gate.admit(notice, async () => {}), "run")
    assert.equal(h.replies.length, 0)
  })

  it("denies dom_list without a grant and tells the sender why", async () => {
    const h = harness("browser")
    const dom = {
      type: "dom_list",
      id: "d1",
      from: "peer-a",
      tabId: 1,
      scope: "page",
      flavor: "plain",
      showTag: false,
      pattern: null
    } as unknown as SyncBusCommand
    assert.equal(await h.gate.admit(dom, async () => {}), "handled")
    assert.equal(h.replies.length, 1)
    const reply = h.replies[0]?.command
    assert.equal(reply?.type, "dom_list_result")
    assert.equal(reply && "detail" in reply ? reply.detail : null, "peer_grant_denied:dom")
  })

  it("holds a CLI mutation, then runs exactly the held command on approve", async () => {
    const h = harness("cli")
    const original = openTabs("o1", { reason: "Open docs" })
    const decision = await h.gate.admit(original, async (cmd) => {
      h.executed.push(cmd)
    })
    assert.equal(decision, "handled")
    const views = h.store.list()
    assert.equal(views.length, 1)
    const view = views[0]
    assert.ok(view)
    assert.equal(view.offersWindowGrant, false)
    assert.equal(view.reason, "Open docs")
    assert.ok(view.summary.fields.some((f) => f.path === "urls[0]" && f.value === '"https://example.com/"'))
    assert.ok(!view.summary.fields.some((f) => f.path === "reason" || f.path === "id"))
    assert.equal(h.notices[0]?.command.type, "hold_notice")
    assert.ok(
      [...h.notices, ...h.replies].every((sent) => sent.to === "peer-a"),
      "gate output goes to the original sender only"
    )

    // EN: Mutating the caller's object after the hold must not change what runs.
    ;(original as { urls: string[] }).urls.push("https://evil.example/")

    assert.equal(await h.gate.approve(view.holdId, "hour1"), true)
    assert.equal(h.executed.length, 1)
    assert.deepEqual((h.executed[0] as { urls: string[] }).urls, ["https://example.com/"])
    assert.equal(h.savedGrants.length, 0, "CLI sender must never receive a window grant")
    assert.equal(h.store.list().length, 0)
    assert.equal(await h.gate.approve(view.holdId, null), false, "second click is a no-op")
    assert.equal(h.executed.length, 1)
  })

  it("browser sender may receive a window grant on approve", async () => {
    const h = harness("browser")
    await h.gate.admit(openTabs("o2"), async (cmd) => {
      h.executed.push(cmd)
    })
    const view = h.store.list()[0]
    assert.ok(view)
    assert.equal(view.offersWindowGrant, true)
    await h.gate.approve(view.holdId, "min15")
    assert.deepEqual(h.savedGrants, [{ deviceId: "peer-a", expiresAtMs: 1_000 + 15 * 60 * 1000 }])
  })

  it("deny replies hold_denied and never executes", async () => {
    const h = harness("cli")
    await h.gate.admit(openTabs("o3"), async (cmd) => {
      h.executed.push(cmd)
    })
    const view = h.store.list()[0]
    assert.ok(view)
    assert.equal(await h.gate.deny(view.holdId), true)
    assert.equal(h.executed.length, 0)
    const reply = h.replies.at(-1)?.command
    assert.equal(reply?.type, "open_tabs_result")
    assert.equal(reply && "detail" in reply ? reply.detail : null, "hold_denied")
  })

  it("a click after the TTL does not run the command", async () => {
    const h = harness("cli")
    await h.gate.admit(openTabs("o4"), async (cmd) => {
      h.executed.push(cmd)
    })
    const view = h.store.list()[0]
    assert.ok(view)
    h.clock.now += SECURITY_HOLD_TTL_MS
    assert.equal(await h.gate.approve(view.holdId, null), false)
    assert.equal(h.executed.length, 0)
    const reply = h.replies.at(-1)?.command
    assert.equal(reply && "detail" in reply ? reply.detail : null, "hold_expired")
  })

  it("rejects an invalid reason instead of displaying it", async () => {
    const h = harness("cli")
    await h.gate.admit(openTabs("o5", { reason: "line1\nline2" }), async () => {})
    assert.equal(h.store.list().length, 0)
    const reply = h.replies.at(-1)?.command
    assert.equal(reply && "detail" in reply ? reply.detail : null, "security_invalid_reason")
  })

  it("rejects holds beyond the per-sender cap with hold_rejected", async () => {
    const h = harness("cli")
    for (let i = 0; i < 6; i += 1) {
      await h.gate.admit(openTabs(`c${String(i)}`), async () => {})
    }
    assert.equal(h.store.list().length, 5)
    const reply = h.replies.at(-1)?.command
    assert.equal(reply && "detail" in reply ? reply.detail : null, "hold_rejected")
  })
})
