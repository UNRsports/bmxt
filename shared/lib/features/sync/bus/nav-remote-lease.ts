/**
 * EN: Receiver-side nav lease (BMXT-WIRE/2 feature `nav_lease`).
 *     A `start` with `leaseMs` arms a timer keyed by (sender, tab); any later nav_control
 *     from the same sender for that tab renews it. On expiry the overlay is stopped and
 *     pending typing is cleared so a vanished driver never leaves the page half-edited.
 *     Overlay ops from a sender that advertised `nav_lease_ctl` are refused (`no_lease`) while
 *     no lease is active (§6.2).
 *     Receiver-only TS: the lease is timers on the receiving browser, not a command decision.
 * JA: 受信側 nav リース。start.leaseMs で (送信元, タブ) ごとにタイマーを張り、
 *     同じ送信元からの nav_control で延長。期限切れで overlay 停止と入力破棄。
 *     `nav_lease_ctl` を申告した送信元の overlay 操作は、リースがない間は no_lease で断る（§6.2）。
 *     受信ブラウザ上のタイマーでありコマンドの判断ではないため TS のみ。
 */

import type { SyncNavControlOp } from "../types.ts"
import { NAV_LEASE_MAX_MS, NAV_LEASE_MIN_MS } from "../wire/wire.gen.ts"

/** EN: Feature a controller advertises when it always arms a lease before overlay ops (§6.2). */
export const NAV_LEASE_CONTROLLER_FEATURE = "nav_lease_ctl"

/**
 * EN: Overlay ops that act on the overlay a `start` set up. Path ops are self-contained one-shots
 *     (no overlay), and start / stop / heartbeat / clear_typing manage the lease or only clean up.
 * JA: start で用意した overlay に作用する操作。path 系は overlay を使わない単発操作。
 *     start / stop / heartbeat / clear_typing はリース管理か後片付けのみ。
 */
export function navOpNeedsLease(kind: SyncNavControlOp["kind"]): boolean {
  switch (kind) {
    case "move":
    case "click":
    case "key":
    case "jump_query":
    case "apply_typing":
      return true
    default:
      return false
  }
}

/** EN: True when the sender advertised `nav_lease_ctl` (null features = unknown or legacy peer). */
export function senderRequiresLease(senderFeatures: readonly string[] | null | undefined): boolean {
  if (senderFeatures === null || senderFeatures === undefined) {
    return false
  }
  return senderFeatures.includes(NAV_LEASE_CONTROLLER_FEATURE)
}

export type NavLeaseExpireHandler = (tabId: number) => void | Promise<void>

type LeaseEntry = {
  leaseMs: number
  timer: ReturnType<typeof setTimeout>
}

export type NavRemoteLeaseTracker = {
  /** EN: Arm (or re-arm) a lease. Returns false when `leaseMs` is out of range. */
  arm: (from: string, tabId: number, leaseMs: number) => boolean
  /** EN: Renew an existing lease; returns false when none is active. */
  renew: (from: string, tabId: number) => boolean
  release: (from: string, tabId: number) => void
  has: (from: string, tabId: number) => boolean
  size: () => number
}

function leaseKey(from: string, tabId: number): string {
  return `${from}\n${String(tabId)}`
}

export function isValidLeaseMs(leaseMs: number): boolean {
  if (!Number.isInteger(leaseMs)) {
    return false
  }
  return leaseMs >= NAV_LEASE_MIN_MS && leaseMs <= NAV_LEASE_MAX_MS
}

export function createNavRemoteLeaseTracker(onExpire: NavLeaseExpireHandler): NavRemoteLeaseTracker {
  const leases = new Map<string, LeaseEntry>()

  const schedule = (key: string, tabId: number, leaseMs: number): void => {
    const existing = leases.get(key)
    if (existing !== undefined) {
      clearTimeout(existing.timer)
    }
    const timer = setTimeout(() => {
      leases.delete(key)
      void Promise.resolve(onExpire(tabId)).catch((err: unknown) => {
        console.warn("[BMXt nav lease] expire handler failed", err)
      })
    }, leaseMs)
    leases.set(key, { leaseMs, timer })
  }

  return {
    arm(from, tabId, leaseMs) {
      if (!isValidLeaseMs(leaseMs)) {
        return false
      }
      schedule(leaseKey(from, tabId), tabId, leaseMs)
      return true
    },
    renew(from, tabId) {
      const key = leaseKey(from, tabId)
      const existing = leases.get(key)
      if (existing === undefined) {
        return false
      }
      schedule(key, tabId, existing.leaseMs)
      return true
    },
    release(from, tabId) {
      const key = leaseKey(from, tabId)
      const existing = leases.get(key)
      if (existing !== undefined) {
        clearTimeout(existing.timer)
        leases.delete(key)
      }
    },
    has(from, tabId) {
      return leases.has(leaseKey(from, tabId))
    },
    size() {
      return leases.size
    }
  }
}
