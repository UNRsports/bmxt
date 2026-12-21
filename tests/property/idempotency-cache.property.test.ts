/**
 * EN: Model-based state-machine test of the BMXT-WIRE/1 §4.2 idempotency cache (fast-check
 *     `fc.commands`, todo §39.B2). A plain reference model — an insertion-ordered list of
 *     remembered keys — is driven side by side with the real cache; every decision, every list of
 *     waiting retries and the size must agree, and the size never exceeds the cap.
 * JA: BMXT-WIRE/1 §4.2 冪等性キャッシュのモデルベース状態機械テスト（fast-check `fc.commands`、
 *     todo §39.B2）。記憶したキーを挿入順に並べただけの参照モデルと実物を並べて動かし、判定 ·
 *     待機中の再送 · 件数が一致し、件数が上限を超えないことを確かめる。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import * as fc from "fast-check"
import {
  createIdempotencyCache,
  IDEMPOTENCY_ENTRY_TTL_MS,
  IDEMPOTENCY_MAX_ENTRIES,
  type IdempotencyCache,
  type IdempotencyDecision
} from "../../shared/lib/features/sync/bus/idempotency-cache.ts"

type ModelEntry = {
  from: string
  key: string
  firstSeenAt: number
  reply: string | null
  executorRequestId: string
  executorCompleted: boolean
  waiting: string[]
}

type Model = {
  now: number
  nextRequest: number
  entries: ModelEntry[]
  /** EN: Request ids that got `execute` (candidates for `complete`). */
  executed: string[]
}

type Real = {
  cache: IdempotencyCache<string>
}

function modelPrune(model: Model): void {
  const kept: ModelEntry[] = []
  for (const entry of model.entries) {
    if (model.now - entry.firstSeenAt <= IDEMPOTENCY_ENTRY_TTL_MS) {
      kept.push(entry)
    }
  }
  model.entries = kept
}

function modelBegin(model: Model, from: string, key: string, requestId: string): IdempotencyDecision<string> {
  modelPrune(model)
  const existing = model.entries.find((entry) => entry.from === from && entry.key === key)
  if (existing === undefined) {
    if (model.entries.length >= IDEMPOTENCY_MAX_ENTRIES) {
      return { kind: "busy" }
    }
    model.entries.push({
      from,
      key,
      firstSeenAt: model.now,
      reply: null,
      executorRequestId: requestId,
      executorCompleted: false,
      waiting: []
    })
    return { kind: "execute" }
  }
  if (existing.reply !== null) {
    return { kind: "replay", reply: existing.reply }
  }
  existing.waiting.push(requestId)
  return { kind: "wait" }
}

function modelComplete(model: Model, requestId: string, reply: string): string[] {
  const entry = model.entries.find((candidate) => candidate.executorRequestId === requestId)
  if (entry === undefined || entry.executorCompleted) {
    return []
  }
  entry.executorCompleted = true
  entry.reply = reply
  const waiting = entry.waiting
  entry.waiting = []
  return waiting
}

class AdvanceCommand implements fc.Command<Model, Real> {
  readonly ms: number
  constructor(ms: number) {
    this.ms = ms
  }
  check(): boolean {
    return true
  }
  run(model: Model): void {
    model.now += this.ms
  }
  toString(): string {
    return `advance(${String(this.ms)})`
  }
}

class BeginCommand implements fc.Command<Model, Real> {
  readonly from: string
  readonly key: string
  constructor(from: string, key: string) {
    this.from = from
    this.key = key
  }
  check(): boolean {
    return true
  }
  run(model: Model, real: Real): void {
    const requestId = `r${String(model.nextRequest)}`
    model.nextRequest += 1
    const expected = modelBegin(model, this.from, this.key, requestId)
    const actual = real.cache.begin(this.from, this.key, requestId, model.now)
    assert.deepEqual(actual, expected, `begin(${this.from}, ${this.key}) at ${String(model.now)}`)
    if (actual.kind === "execute") {
      model.executed.push(requestId)
    }
    assert.equal(real.cache.size(), model.entries.length)
    assert.ok(real.cache.size() <= IDEMPOTENCY_MAX_ENTRIES, "never more keys than the cap")
  }
  toString(): string {
    return `begin(${this.from}, ${this.key})`
  }
}

class CompleteCommand implements fc.Command<Model, Real> {
  readonly pick: number
  readonly reply: string
  constructor(pick: number, reply: string) {
    this.pick = pick
    this.reply = reply
  }
  check(model: Readonly<Model>): boolean {
    return model.executed.length > 0
  }
  run(model: Model, real: Real): void {
    const requestId = model.executed[this.pick % model.executed.length]!
    const expected = modelComplete(model, requestId, this.reply)
    const actual = real.cache.complete(requestId, this.reply)
    assert.deepEqual(actual, expected, `complete(${requestId})`)
  }
  toString(): string {
    return `complete(#${String(this.pick)}, ${this.reply})`
  }
}

class CompleteUnknownCommand implements fc.Command<Model, Real> {
  check(): boolean {
    return true
  }
  run(_model: Model, real: Real): void {
    assert.deepEqual(real.cache.complete("never-sent", "x"), [])
  }
  toString(): string {
    return "complete(unknown)"
  }
}

function initialModel(): Model {
  return { now: 1_000_000, nextRequest: 0, entries: [], executed: [] }
}

const sender = fc.constantFrom("device-a", "device-b")

/** EN: `beginWeight` repeats the begin arbitrary so arrivals outnumber the other commands. */
function commandsWith(keySpace: number, maxAdvanceMs: number, maxCommands: number, beginWeight: number) {
  const begin = fc
    .tuple(sender, fc.integer({ min: 0, max: keySpace - 1 }))
    .map(([from, key]) => new BeginCommand(from, `k${String(key)}`))
  const arbitraries: fc.Arbitrary<fc.Command<Model, Real>>[] = [
    fc.integer({ min: 1, max: maxAdvanceMs }).map((ms) => new AdvanceCommand(ms)),
    fc.tuple(fc.nat(), fc.string({ maxLength: 8 })).map(([pick, reply]) => new CompleteCommand(pick, reply)),
    fc.constant(new CompleteUnknownCommand())
  ]
  for (let i = 0; i < beginWeight; i += 1) {
    arbitraries.push(begin)
  }
  return fc.commands(arbitraries, { maxCommands, size: "max" })
}

describe("idempotency cache (model-based, fast-check)", () => {
  it("agrees with the reference model on short timelines (TTL edges)", () => {
    fc.assert(
      fc.property(commandsWith(6, 60_000, 120, 1), (cmds) => {
        fc.modelRun(() => ({ model: initialModel(), real: { cache: createIdempotencyCache<string>() } }), cmds)
      }),
      { numRuns: 300 }
    )
  })

  it("agrees with the reference model and holds the cap under many keys", () => {
    fc.assert(
      fc.property(commandsWith(400, 200, 1_200, 12), (cmds) => {
        fc.modelRun(() => ({ model: initialModel(), real: { cache: createIdempotencyCache<string>() } }), cmds)
      }),
      // EN: Shrinking a 1 200-step run takes minutes; the failing sequence is reported as-is.
      { numRuns: 20, endOnFailure: true }
    )
  })

  it("a full table refuses new keys as busy and forgets none of the keys inside their TTL", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: IDEMPOTENCY_MAX_ENTRIES + 64 }),
        fc.integer({ min: 0, max: 50 }),
        (distinctKeys, gapMs) => {
          const cache = createIdempotencyCache<string>()
          let now = 0
          for (let i = 0; i < distinctKeys; i += 1) {
            const decision = cache.begin("device-a", `k${String(i)}`, `r${String(i)}`, now)
            const expected = i < IDEMPOTENCY_MAX_ENTRIES ? "execute" : "busy"
            assert.equal(decision.kind, expected, `key ${String(i)}`)
            assert.ok(cache.size() <= IDEMPOTENCY_MAX_ENTRIES, `size ${String(cache.size())} after ${String(i + 1)} keys`)
            now += gapMs
          }
          if (now > IDEMPOTENCY_ENTRY_TTL_MS) {
            return
          }
          const remembered = Math.min(distinctKeys, IDEMPOTENCY_MAX_ENTRIES)
          for (let i = 0; i < remembered; i += 1) {
            const again = cache.begin("device-a", `k${String(i)}`, `retry${String(i)}`, now)
            assert.equal(again.kind, "wait", `key ${String(i)} is still remembered`)
          }
        }
      ),
      { numRuns: 200 }
    )
  })

  it("after the TTL a full table accepts new keys again", () => {
    const cache = createIdempotencyCache<string>()
    for (let i = 0; i < IDEMPOTENCY_MAX_ENTRIES; i += 1) {
      assert.equal(cache.begin("device-a", `k${String(i)}`, `r${String(i)}`, 0).kind, "execute")
    }
    assert.equal(cache.begin("device-a", "new", "r-new", IDEMPOTENCY_ENTRY_TTL_MS).kind, "busy")
    assert.equal(cache.begin("device-a", "new", "r-new2", IDEMPOTENCY_ENTRY_TTL_MS + 1).kind, "execute")
    assert.equal(cache.size(), 1)
  })

  it("within the TTL a key is executed at most once, even past the cap (§6.5, NoDoubleApply)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(sender, fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 400 })), {
          maxLength: 1_000
        }),
        (arrivals) => {
          const cache = createIdempotencyCache<string>()
          const executed = new Set<string>()
          let now = 0
          let request = 0
          for (const [from, key, gap] of arrivals) {
            now += gap
            if (now > IDEMPOTENCY_ENTRY_TTL_MS) {
              break
            }
            const decision = cache.begin(from, `k${String(key)}`, `r${String(request)}`, now)
            request += 1
            const name = `${from}\n${String(key)}`
            if (decision.kind === "execute") {
              assert.ok(!executed.has(name), `${name} executed twice inside the TTL`)
              executed.add(name)
            }
          }
        }
      ),
      { numRuns: 300 }
    )
  })
})
