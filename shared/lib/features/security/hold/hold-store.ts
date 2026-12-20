/**
 * EN: Held mutate requests in this BMXt window's memory. Queue transitions (caps, TTL, duplicates)
 *     are decided by Rust (`bmxt-security`); this file only keeps the frozen command and its
 *     resume callback next to each entry. A reload drops every hold (safe side: nothing runs).
 * JA: 保留中の書き換え要求（BMXt ウィンドウのメモリ）。上限 · 期限 · 重複の判定は Rust。
 *     ここは凍結した命令と再開コールバックを保持するだけ。再読み込みで全保留は破棄（安全側）。
 */

import type { SyncBusCommand } from "../../sync/types.ts"
import {
  securityHoldAdmit,
  securityHoldExpire,
  securityHoldTake,
  type SecurityAdmitOutcome,
  type SecurityHoldQueue,
  type SecuritySenderKind
} from "../policy/policy-glue.ts"
import type { HeldSummary } from "./summarize-held.ts"
import type { AdmittedCommand } from "../gate/gate.ts"

export type HeldRequestView = {
  holdId: string
  from: string
  senderLabel: string
  senderKind: SecuritySenderKind
  offersWindowGrant: boolean
  reason: string | null
  summary: HeldSummary
  createdAtMs: number
  expiresAtMs: number
}

/** EN: Runs a held command after approval; only BMXt-gate can produce the argument. */
export type HeldExecute = (command: AdmittedCommand) => Promise<void>

export type HeldRecord = {
  view: HeldRequestView
  command: Readonly<SyncBusCommand>
  execute: HeldExecute
}

export type HoldAdmitInput = {
  holdId: string
  command: Readonly<SyncBusCommand>
  execute: HeldExecute
  senderLabel: string
  senderKind: SecuritySenderKind
  offersWindowGrant: boolean
  reason: string | null
  summary: HeldSummary
}

export type HoldTakeResult =
  | { kind: "taken"; record: HeldRecord }
  | { kind: "expired"; record: HeldRecord }
  | { kind: "missing" }

export type HoldStore = {
  admit(input: HoldAdmitInput, nowMs: number): { outcome: SecurityAdmitOutcome; expired: HeldRecord[] }
  take(holdId: string, nowMs: number): HoldTakeResult
  expire(nowMs: number): HeldRecord[]
  list(): readonly HeldRequestView[]
  nextExpiryMs(): number | null
  subscribe(listener: () => void): () => void
}

export function createHoldStore(): HoldStore {
  let queue: SecurityHoldQueue = { entries: [] }
  const records = new Map<string, HeldRecord>()
  const listeners = new Set<() => void>()
  let snapshot: readonly HeldRequestView[] = []

  function publish(): void {
    snapshot = queue.entries
      .map((entry) => records.get(entry.holdId)?.view)
      .filter((view): view is HeldRequestView => view !== undefined)
    for (const listener of listeners) {
      listener()
    }
  }

  function detach(holdIds: readonly string[]): HeldRecord[] {
    const out: HeldRecord[] = []
    for (const holdId of holdIds) {
      const record = records.get(holdId)
      if (record !== undefined) {
        records.delete(holdId)
        out.push(record)
      }
    }
    return out
  }

  return {
    admit(input, nowMs) {
      const result = securityHoldAdmit(
        queue,
        {
          holdId: input.holdId,
          requestId: input.command.id,
          from: input.command.from,
          requestType: input.command.type
        },
        nowMs
      )
      if (result === null) {
        return { outcome: "invalid", expired: [] }
      }
      queue = result.queue
      const expired = detach(result.expired.map((e) => e.holdId))
      if (result.outcome === "admitted") {
        const entry = queue.entries.find((e) => e.holdId === input.holdId)
        if (entry !== undefined) {
          records.set(input.holdId, {
            command: input.command,
            execute: input.execute,
            view: {
              holdId: input.holdId,
              from: input.command.from,
              senderLabel: input.senderLabel,
              senderKind: input.senderKind,
              offersWindowGrant: input.offersWindowGrant,
              reason: input.reason,
              summary: input.summary,
              createdAtMs: entry.createdAtMs,
              expiresAtMs: entry.expiresAtMs
            }
          })
        }
      }
      publish()
      return { outcome: result.outcome, expired }
    },

    take(holdId, nowMs) {
      const result = securityHoldTake(queue, holdId, nowMs)
      if (result === null) {
        return { kind: "missing" }
      }
      queue = result.queue
      const record = records.get(holdId)
      if (record === undefined) {
        publish()
        return { kind: "missing" }
      }
      records.delete(holdId)
      publish()
      if (result.entry === null) {
        return { kind: "expired", record }
      }
      return { kind: "taken", record }
    },

    expire(nowMs) {
      const result = securityHoldExpire(queue, nowMs)
      if (result === null) {
        return []
      }
      queue = result.queue
      const expired = detach(result.expired.map((e) => e.holdId))
      if (expired.length > 0) {
        publish()
      }
      return expired
    },

    list() {
      return snapshot
    },

    nextExpiryMs() {
      let next: number | null = null
      for (const entry of queue.entries) {
        if (next === null || entry.expiresAtMs < next) {
          next = entry.expiresAtMs
        }
      }
      return next
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
