/**
 * EN: BMXT-WIRE/2 L3 disconnect norms — idempotency de-duplication, nav lease, remote nav
 *     driver retry key, capability normalization.
 * JA: BMXT-WIRE/2 L3 切断時の規範 — 重複排除・nav リース・リモート nav 再送キー・capability 正規化。
 */

import assert from "node:assert/strict"
import { describe, it, mock } from "node:test"
import {
  createIdempotencyCache,
  IDEMPOTENCY_ENTRY_TTL_MS,
  IDEMPOTENCY_MAX_ENTRIES
} from "../../../../shared/lib/features/sync/bus/idempotency-cache.ts"
import {
  createNavRemoteLeaseTracker,
  isValidLeaseMs,
  NAV_LEASE_CONTROLLER_FEATURE,
  navOpNeedsLease,
  senderRequiresLease
} from "../../../../shared/lib/features/sync/bus/nav-remote-lease.ts"
import {
  navDetailFromLocal,
  navDetailFromResult
} from "../../../../shared/lib/features/sync/bus/nav-control-detail.ts"
import { normalizePeerCapabilities } from "../../../../shared/lib/features/sync/compat/evaluate-compat.ts"
import {
  createRemoteNavTabDriver,
  NAV_COMMIT_OUTCOME_UNKNOWN_REASON,
  NAV_REMOTE_UNSUPPORTED_REASON,
  type RemoteNavTransport
} from "../../../../shared/lib/features/nav/nav-tab-driver.ts"
import {
  IDEMPOTENCY_RETRY_WINDOW_MS,
  NAV_NO_LEASE_DETAIL
} from "../../../../shared/lib/features/sync/wire/wire.gen.ts"
import type { SyncNavControlOutcome } from "../../../../shared/lib/features/sync/bus/nav-control-detail.ts"
import type { SyncNavControlSendOptions } from "../../../../shared/lib/features/sync/stabilizers/command-bus.ts"
import type { SyncNavControlOp } from "../../../../shared/lib/features/sync/types.ts"

describe("idempotency cache", () => {
  it("executes once, replays after completion", () => {
    const cache = createIdempotencyCache<string>()
    assert.deepEqual(cache.begin("dev-a", "k1", "req-1", 0), { kind: "execute" })
    assert.deepEqual(cache.complete("req-1", "reply-1"), [])
    assert.deepEqual(cache.begin("dev-a", "k1", "req-2", 10), { kind: "replay", reply: "reply-1" })
  })

  it("queues retries that arrive while the first is in flight", () => {
    const cache = createIdempotencyCache<string>()
    cache.begin("dev-a", "k1", "req-1", 0)
    assert.deepEqual(cache.begin("dev-a", "k1", "req-2", 1), { kind: "wait" })
    assert.deepEqual(cache.complete("req-1", "reply-1"), ["req-2"])
  })

  it("abandon forgets a refused key so a later retry executes", () => {
    const cache = createIdempotencyCache<string>()
    cache.begin("dev-a", "k1", "req-1", 0)
    assert.deepEqual(cache.begin("dev-a", "k1", "req-2", 1), { kind: "wait" })
    assert.deepEqual(cache.abandon("req-1"), ["req-2"])
    assert.equal(cache.size(), 0)
    assert.deepEqual(cache.begin("dev-a", "k1", "req-3", 2), { kind: "execute" })
    assert.deepEqual(cache.abandon("unknown-req"), [])
  })

  it("scopes keys per sender", () => {
    const cache = createIdempotencyCache<string>()
    cache.begin("dev-a", "k1", "req-1", 0)
    assert.deepEqual(cache.begin("dev-b", "k1", "req-2", 0), { kind: "execute" })
  })

  it("forgets keys after the TTL and caps entries", () => {
    const cache = createIdempotencyCache<string>()
    cache.begin("dev-a", "k1", "req-1", 0)
    cache.complete("req-1", "reply-1")
    assert.deepEqual(cache.begin("dev-a", "k1", "req-2", IDEMPOTENCY_ENTRY_TTL_MS + 1), {
      kind: "execute"
    })
    for (let i = 0; i < IDEMPOTENCY_MAX_ENTRIES + 20; i += 1) {
      cache.begin("dev-a", `bulk-${String(i)}`, `bulk-req-${String(i)}`, IDEMPOTENCY_ENTRY_TTL_MS + 2)
    }
    assert.deepEqual(cache.begin("dev-a", "trigger-prune", "req-x", IDEMPOTENCY_ENTRY_TTL_MS + 3), {
      kind: "busy"
    })
    assert.equal(cache.size(), IDEMPOTENCY_MAX_ENTRIES)
  })
})

describe("nav remote lease", () => {
  it("requires a lease only for overlay ops from nav_lease_ctl senders", () => {
    for (const kind of ["move", "click", "key", "jump_query", "apply_typing"] as const) {
      assert.equal(navOpNeedsLease(kind), true, kind)
    }
    for (const kind of [
      "start",
      "stop",
      "heartbeat",
      "clear_typing",
      "click_path",
      "move_path",
      "type_path"
    ] as const) {
      assert.equal(navOpNeedsLease(kind), false, kind)
    }
    assert.equal(senderRequiresLease(null), false)
    assert.equal(senderRequiresLease(undefined), false)
    assert.equal(senderRequiresLease(["nav_control", "nav_lease"]), false)
    assert.equal(senderRequiresLease(["nav_lease", NAV_LEASE_CONTROLLER_FEATURE]), true)
    assert.equal(NAV_LEASE_CONTROLLER_FEATURE, "nav_lease_ctl")
  })

  it("validates lease range", () => {
    assert.equal(isValidLeaseMs(1999), false)
    assert.equal(isValidLeaseMs(2000), true)
    assert.equal(isValidLeaseMs(60000), true)
    assert.equal(isValidLeaseMs(60001), false)
    assert.equal(isValidLeaseMs(2500.5), false)
  })

  it("expires without renewal and stays alive with renewal", () => {
    mock.timers.enable({ apis: ["setTimeout"] })
    try {
      const expired: number[] = []
      const tracker = createNavRemoteLeaseTracker((tabId) => {
        expired.push(tabId)
      })
      assert.equal(tracker.arm("dev-a", 7, 3000), true)
      mock.timers.tick(2000)
      assert.equal(tracker.renew("dev-a", 7), true)
      mock.timers.tick(2000)
      assert.deepEqual(expired, [])
      mock.timers.tick(1001)
      assert.deepEqual(expired, [7])
      assert.equal(tracker.has("dev-a", 7), false)
      assert.equal(tracker.renew("dev-a", 7), false)
    } finally {
      mock.timers.reset()
    }
  })

  it("release cancels expiry; other senders do not renew", () => {
    mock.timers.enable({ apis: ["setTimeout"] })
    try {
      const expired: number[] = []
      const tracker = createNavRemoteLeaseTracker((tabId) => {
        expired.push(tabId)
      })
      tracker.arm("dev-a", 1, 2000)
      assert.equal(tracker.renew("dev-b", 1), false)
      tracker.release("dev-a", 1)
      mock.timers.tick(5000)
      assert.deepEqual(expired, [])
      assert.equal(tracker.arm("dev-a", 1, 100), false)
    } finally {
      mock.timers.reset()
    }
  })
})

describe("nav_control_result detail", () => {
  it("clips local detail to wire limits", () => {
    const detail = navDetailFromLocal({
      initialValue: "x".repeat(25000),
      targetLabel: "y".repeat(2000),
      jumpMatchCount: -1,
      selectedPath: [0, 1.5, 2]
    })
    assert.equal(detail.initialValue?.length, 24000)
    assert.equal(detail.targetLabel?.length, 1536)
    assert.equal(detail.jumpMatchCount, undefined)
    assert.deepEqual(detail.selectedPath, [0, 2])
  })

  it("returns null when a legacy receiver sent no detail", () => {
    assert.equal(
      navDetailFromResult({
        type: "nav_control_result",
        id: "r",
        replyTo: "q",
        from: "d",
        ok: true,
        detail: null
      }),
      null
    )
  })
})

describe("capabilities normalization", () => {
  it("drops unknown tokens, dedupes, sorts; null when absent", () => {
    assert.deepEqual(
      normalizePeerCapabilities(["translator:ja-en", "future:cap", "nav_remote_accept", "translator:ja-en", 3]),
      ["nav_remote_accept", "translator:ja-en"]
    )
    assert.equal(normalizePeerCapabilities(undefined), null)
    assert.equal(normalizePeerCapabilities("nav_remote_accept"), null)
  })
})

type SentCall = { op: SyncNavControlOp; options: SyncNavControlSendOptions | undefined }

function fakeTransport(
  replies: SyncNavControlOutcome[],
  overrides: Partial<RemoteNavTransport> = {}
): { transport: RemoteNavTransport; sent: SentCall[] } {
  const sent: SentCall[] = []
  const transport: RemoteNavTransport = {
    async send(_deviceId, _tabId, op, options) {
      sent.push({ op, options })
      return replies.shift() ?? { ok: true, detail: null, extra: null }
    },
    peerSupportsLease: () => false,
    peerAcceptsRemoteNav: () => true,
    tabTitle: () => "remote",
    ...overrides
  }
  return { transport, sent }
}

describe("remote nav driver", () => {
  it("re-commit of the same text after a disconnect reuses the idempotency key", async () => {
    const { transport, sent } = fakeTransport([
      { ok: false, detail: "disconnected", extra: null },
      { ok: true, detail: null, extra: null }
    ])
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    const first = await driver.applyTyping(5, "Hello")
    assert.equal(first.ok, false)
    const second = await driver.applyTyping(5, "Hello")
    assert.equal(second.ok, true)
    assert.equal(sent.length, 2)
    const key1 = sent[0]!.options?.idempotencyKey
    assert.ok(typeof key1 === "string" && key1.length > 0 && key1.length <= 192)
    assert.equal(sent[1]!.options?.idempotencyKey, key1)

    await driver.applyTyping(5, "Different")
    assert.notEqual(sent[2]!.options?.idempotencyKey, key1)
  })

  it("does not re-send a key after the retry window; the next commit is a new request", async () => {
    mock.timers.enable({ apis: ["Date"], now: 1_000_000 })
    try {
      const { transport, sent } = fakeTransport([
        { ok: false, detail: "disconnected", extra: null },
        { ok: true, detail: null, extra: null }
      ])
      const driver = createRemoteNavTabDriver("dev-ff", transport)
      assert.equal((await driver.applyTyping(5, "Hello")).ok, false)
      mock.timers.tick(IDEMPOTENCY_RETRY_WINDOW_MS)
      const late = await driver.applyTyping(5, "Hello")
      assert.deepEqual(late, { ok: false, reason: NAV_COMMIT_OUTCOME_UNKNOWN_REASON })
      assert.equal(sent.length, 1)

      const fresh = await driver.applyTyping(5, "Hello")
      assert.equal(fresh.ok, true)
      assert.equal(sent.length, 2)
      assert.notEqual(sent[1]!.options?.idempotencyKey, sent[0]!.options?.idempotencyKey)
    } finally {
      mock.timers.reset()
    }
  })

  it("re-sends the same key just inside the retry window", async () => {
    mock.timers.enable({ apis: ["Date"], now: 1_000_000 })
    try {
      const { transport, sent } = fakeTransport([{ ok: false, detail: "busy", extra: null }])
      const driver = createRemoteNavTabDriver("dev-ff", transport)
      await driver.applyTyping(5, "Hello")
      mock.timers.tick(IDEMPOTENCY_RETRY_WINDOW_MS - 1)
      await driver.applyTyping(5, "Hello")
      assert.equal(sent.length, 2)
      assert.equal(sent[1]!.options?.idempotencyKey, sent[0]!.options?.idempotencyKey)
      assert.ok(IDEMPOTENCY_RETRY_WINDOW_MS < IDEMPOTENCY_ENTRY_TTL_MS)
    } finally {
      mock.timers.reset()
    }
  })

  it("rejects text over the wire limit without sending", async () => {
    const { transport, sent } = fakeTransport([])
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    const res = await driver.applyTyping(5, "a".repeat(24001))
    assert.equal(res.ok, false)
    assert.equal(sent.length, 0)
  })

  it("counts the typing limit in UTF-8 bytes (8001 kana = 24003 bytes)", async () => {
    const { transport, sent } = fakeTransport([])
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    const res = await driver.applyTyping(5, "あ".repeat(8001))
    assert.equal(res.ok, false)
    assert.equal(sent.length, 0)
  })

  it("does not start when the peer advertises no nav_remote_accept", async () => {
    const { transport, sent } = fakeTransport([], { peerAcceptsRemoteNav: () => false })
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    const res = await driver.start(5, null, true)
    assert.equal(res.ok, false)
    assert.equal("reason" in res ? res.reason : "", "remote_nav_disabled")
    assert.equal(sent.length, 0)
  })

  it("sends leaseMs and heartbeats only to nav_lease peers; stop ends heartbeat", async () => {
    mock.timers.enable({ apis: ["setInterval"] })
    try {
      const { transport, sent } = fakeTransport([], { peerSupportsLease: () => true })
      const driver = createRemoteNavTabDriver("dev-ff", transport)
      await driver.start(5, null, true)
      assert.equal(sent[0]!.op.kind, "start")
      assert.equal(sent[0]!.op.kind === "start" ? sent[0]!.op.leaseMs : -1, 15000)
      mock.timers.tick(5000)
      assert.equal(sent[1]!.op.kind, "heartbeat")
      await driver.stop(5)
      const countAfterStop = sent.length
      mock.timers.tick(20000)
      assert.equal(sent.length, countAfterStop)
    } finally {
      mock.timers.reset()
    }
  })

  it("on no_lease re-arms with a lease once and re-sends the commit with the same key", async () => {
    mock.timers.enable({ apis: ["setInterval"] })
    try {
      const { transport, sent } = fakeTransport([
        { ok: true, detail: null, extra: null },
        { ok: false, detail: NAV_NO_LEASE_DETAIL, extra: null }
      ])
      const driver = createRemoteNavTabDriver("dev-ff", transport)
      await driver.start(5, null, false)
      assert.equal(sent[0]!.op.kind === "start" ? sent[0]!.op.leaseMs : -1, undefined)
      const res = await driver.applyTyping(5, "Hello")
      assert.equal(res.ok, true)
      assert.deepEqual(
        sent.map((c) => c.op.kind),
        ["start", "apply_typing", "start", "apply_typing"]
      )
      const rearm = sent[2]!.op
      assert.equal(rearm.kind === "start" ? rearm.leaseMs : -1, 15000)
      assert.equal(rearm.kind === "start" ? rearm.useCenter : null, false)
      assert.equal(sent[3]!.options?.idempotencyKey, sent[1]!.options?.idempotencyKey)
      mock.timers.tick(5000)
      assert.equal(sent[4]!.op.kind, "heartbeat")
      await driver.stop(5)
    } finally {
      mock.timers.reset()
    }
  })

  it("re-arms at most once and reports a second no_lease", async () => {
    const noLease: SyncNavControlOutcome = { ok: false, detail: NAV_NO_LEASE_DETAIL, extra: null }
    const { transport, sent } = fakeTransport([
      { ok: true, detail: null, extra: null },
      noLease,
      { ok: true, detail: null, extra: null },
      noLease
    ])
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    await driver.start(5, null, true)
    const res = await driver.click(5)
    assert.deepEqual(res, { ok: false, reason: NAV_NO_LEASE_DETAIL })
    assert.equal(sent.length, 4)
    driver.dispose()
  })

  it("does not re-arm when nothing was started or the refusal is not no_lease", async () => {
    const { transport, sent } = fakeTransport([
      { ok: false, detail: NAV_NO_LEASE_DETAIL, extra: null },
      { ok: true, detail: null, extra: null },
      { ok: false, detail: "remote_nav_disabled", extra: null }
    ])
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    assert.equal((await driver.move(5, 1, 0, true)).ok, false)
    assert.equal(sent.length, 1)
    await driver.start(5, null, true)
    assert.equal((await driver.click(5)).ok, false)
    assert.deepEqual(
      sent.map((c) => c.op.kind),
      ["move", "start", "click"]
    )
    driver.dispose()
  })

  it("maps wire-less overlay features to remote-unsupported", async () => {
    const { transport, sent } = fakeTransport([])
    const driver = createRemoteNavTabDriver("dev-ff", transport)
    const res = await driver.toggleMenu(5)
    assert.equal("reason" in res ? res.reason : "", NAV_REMOTE_UNSUPPORTED_REASON)
    assert.equal(sent.length, 0)
  })
})
