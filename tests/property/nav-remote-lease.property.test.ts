/**
 * EN: Model-based state-machine test of the receiver nav lease (BMXT-WIRE/2 §6.2 `nav_lease`,
 *     todo §39.B2) under `node:test` mock timers. A reference model keeps one deadline per
 *     (sender, tab); after every step the live leases, the size and the expiry callbacks must
 *     match the model: a lease fires exactly once at its deadline unless renewed or released.
 * JA: 受信側 nav リース（BMXT-WIRE/2 §6.2 `nav_lease`、todo §39.B2）のモデルベース状態機械テスト。
 *     `node:test` の擬似タイマーを使う。参照モデルは (送信元, タブ) ごとの期限を 1 つ持ち、各操作の後で
 *     有効なリース · 件数 · 期限切れの呼び出しが一致することを確かめる。延長も解放もなければ期限に 1 回だけ発火する。
 */

import assert from "node:assert/strict"
import { describe, it, mock } from "node:test"
import * as fc from "fast-check"
import {
  createNavRemoteLeaseTracker,
  isValidLeaseMs,
  type NavRemoteLeaseTracker
} from "../../shared/lib/features/sync/bus/nav-remote-lease.ts"
import { NAV_LEASE_MAX_MS, NAV_LEASE_MIN_MS } from "../../shared/lib/features/sync/wire/wire.gen.ts"

type ModelLease = { leaseMs: number; deadline: number }

type Model = {
  now: number
  leases: Map<string, ModelLease>
  expired: number[]
}

type Real = {
  tracker: NavRemoteLeaseTracker
  expired: number[]
}

function keyOf(from: string, tabId: number): string {
  return `${from}\n${String(tabId)}`
}

function tabOf(key: string): number {
  return Number(key.split("\n")[1])
}

function sorted(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b)
}

function assertSame(model: Model, real: Real, from: string, tabId: number): void {
  assert.equal(real.tracker.size(), model.leases.size, "lease count")
  assert.equal(real.tracker.has(from, tabId), model.leases.has(keyOf(from, tabId)), "lease presence")
  assert.deepEqual(sorted(real.expired), sorted(model.expired), "expiry callbacks")
}

class ArmCommand implements fc.Command<Model, Real> {
  readonly from: string
  readonly tabId: number
  readonly leaseMs: number
  constructor(from: string, tabId: number, leaseMs: number) {
    this.from = from
    this.tabId = tabId
    this.leaseMs = leaseMs
  }
  check(): boolean {
    return true
  }
  run(model: Model, real: Real): void {
    const accepted = real.tracker.arm(this.from, this.tabId, this.leaseMs)
    const valid = isValidLeaseMs(this.leaseMs)
    assert.equal(accepted, valid, `arm accepts exactly the leases in range (${String(this.leaseMs)})`)
    if (valid) {
      model.leases.set(keyOf(this.from, this.tabId), {
        leaseMs: this.leaseMs,
        deadline: model.now + this.leaseMs
      })
    }
    assertSame(model, real, this.from, this.tabId)
  }
  toString(): string {
    return `arm(${this.from}, ${String(this.tabId)}, ${String(this.leaseMs)})`
  }
}

class RenewCommand implements fc.Command<Model, Real> {
  readonly from: string
  readonly tabId: number
  constructor(from: string, tabId: number) {
    this.from = from
    this.tabId = tabId
  }
  check(): boolean {
    return true
  }
  run(model: Model, real: Real): void {
    const key = keyOf(this.from, this.tabId)
    const lease = model.leases.get(key)
    const renewed = real.tracker.renew(this.from, this.tabId)
    assert.equal(renewed, lease !== undefined, "renew succeeds only on a live lease")
    if (lease !== undefined) {
      model.leases.set(key, { leaseMs: lease.leaseMs, deadline: model.now + lease.leaseMs })
    }
    assertSame(model, real, this.from, this.tabId)
  }
  toString(): string {
    return `renew(${this.from}, ${String(this.tabId)})`
  }
}

class ReleaseCommand implements fc.Command<Model, Real> {
  readonly from: string
  readonly tabId: number
  constructor(from: string, tabId: number) {
    this.from = from
    this.tabId = tabId
  }
  check(): boolean {
    return true
  }
  run(model: Model, real: Real): void {
    real.tracker.release(this.from, this.tabId)
    model.leases.delete(keyOf(this.from, this.tabId))
    assertSame(model, real, this.from, this.tabId)
  }
  toString(): string {
    return `release(${this.from}, ${String(this.tabId)})`
  }
}

class AdvanceCommand implements fc.Command<Model, Real> {
  readonly ms: number
  constructor(ms: number) {
    this.ms = ms
  }
  check(): boolean {
    return true
  }
  run(model: Model, real: Real): void {
    model.now += this.ms
    for (const [key, lease] of [...model.leases]) {
      if (lease.deadline <= model.now) {
        model.leases.delete(key)
        model.expired.push(tabOf(key))
      }
    }
    mock.timers.tick(this.ms)
    assert.equal(real.tracker.size(), model.leases.size, "lease count after time passes")
    assert.deepEqual(sorted(real.expired), sorted(model.expired), "every due lease fired exactly once")
  }
  toString(): string {
    return `advance(${String(this.ms)})`
  }
}

const sender = fc.constantFrom("device-a", "device-b")
const tab = fc.integer({ min: 1, max: 3 })
const leaseMs = fc.oneof(
  fc.integer({ min: NAV_LEASE_MIN_MS, max: NAV_LEASE_MAX_MS }),
  fc.constantFrom(NAV_LEASE_MIN_MS - 1, NAV_LEASE_MAX_MS + 1, 0, -5, 2500.5, Number.NaN)
)

const commands = fc.commands(
  [
    fc.tuple(sender, tab, leaseMs).map(([from, tabId, ms]) => new ArmCommand(from, tabId, ms)),
    fc.tuple(sender, tab).map(([from, tabId]) => new RenewCommand(from, tabId)),
    fc.tuple(sender, tab).map(([from, tabId]) => new ReleaseCommand(from, tabId)),
    fc.integer({ min: 1, max: 30_000 }).map((ms) => new AdvanceCommand(ms))
  ],
  { maxCommands: 80, size: "max" }
)

describe("nav remote lease (model-based, fast-check + mock timers)", () => {
  it("live leases and expiry callbacks always match the reference model", () => {
    fc.assert(
      fc.property(commands, (cmds) => {
        mock.timers.enable({ apis: ["setTimeout"] })
        try {
          const expired: number[] = []
          const tracker = createNavRemoteLeaseTracker((tabId) => {
            expired.push(tabId)
          })
          fc.modelRun(() => ({ model: { now: 0, leases: new Map(), expired: [] }, real: { tracker, expired } }), cmds)
        } finally {
          mock.timers.reset()
        }
      }),
      { numRuns: 200 }
    )
  })
})
