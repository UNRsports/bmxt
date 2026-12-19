/**
 * EN: Receiver-side nav lease (BMXT-WIRE/1 feature `nav_lease`).
 *     A `start` with `leaseMs` arms a timer keyed by (sender, tab); any later nav_control
 *     from the same sender for that tab renews it. On expiry the overlay is stopped and
 *     pending typing is cleared so a vanished driver never leaves the page half-edited.
 * JA: 受信側 nav リース。start.leaseMs で (送信元, タブ) ごとにタイマーを張り、
 *     同じ送信元からの nav_control で延長。期限切れで overlay 停止と入力破棄。
 */

import { NAV_LEASE_MAX_MS, NAV_LEASE_MIN_MS } from "../wire/wire.gen.ts"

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
