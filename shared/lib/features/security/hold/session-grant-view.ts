/**
 * EN: Prompt session grants as shown in this BMXt window (todo §49). The grants and whether the
 *     red frame is shown come from the Rust `view` effect; this store only keeps the latest one.
 * JA: この BMXt ウィンドウに表示するプロンプト窓のあいだの許可（todo §49）。許可一覧と赤枠の有無は
 *     Rust の `view` 効果で決まり、ここは最新の内容を保つだけ。
 */

import { senderLabelOf } from "../gate/sender-label.ts"

export type SessionGrantView = { deviceId: string; label: string }

export type SessionGrantsSnapshot = {
  grants: readonly SessionGrantView[]
  watch: boolean
}

export type SessionGrantStore = {
  publish(raw: readonly unknown[], watch: boolean): void
  get(): SessionGrantsSnapshot
  subscribe(listener: () => void): () => void
}

function decodeGrant(raw: unknown): SessionGrantView | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const o = raw as Record<string, unknown>
  if (typeof o.deviceId !== "string" || o.deviceId.length === 0) {
    return null
  }
  const displayName = typeof o.displayName === "string" ? o.displayName : null
  return { deviceId: o.deviceId, label: senderLabelOf(displayName, o.deviceId) }
}

function sameSnapshot(a: SessionGrantsSnapshot, b: SessionGrantsSnapshot): boolean {
  if (a.watch !== b.watch || a.grants.length !== b.grants.length) {
    return false
  }
  return a.grants.every((grant, index) => {
    const other = b.grants[index]
    return other !== undefined && grant.deviceId === other.deviceId && grant.label === other.label
  })
}

export function createSessionGrantStore(): SessionGrantStore {
  let snapshot: SessionGrantsSnapshot = { grants: [], watch: false }
  const listeners = new Set<() => void>()
  return {
    publish(raw, watch) {
      const grants: SessionGrantView[] = []
      for (const item of raw) {
        const grant = decodeGrant(item)
        if (grant !== null) {
          grants.push(grant)
        }
      }
      const next = { grants, watch }
      if (sameSnapshot(snapshot, next)) {
        return
      }
      snapshot = next
      for (const listener of listeners) {
        listener()
      }
    },
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}

/** EN: Peer names for the connection bar, with granted peers marked. */
export function markGrantedPeers(
  peers: readonly { deviceId: string; displayName: string }[],
  granted: ReadonlySet<string>,
  mark: (name: string) => string
): { names: string[]; anyGranted: boolean } {
  const names: string[] = []
  let anyGranted = false
  for (const peer of peers) {
    if (granted.has(peer.deviceId)) {
      anyGranted = true
      names.push(mark(peer.displayName))
    } else {
      names.push(peer.displayName)
    }
  }
  return { names, anyGranted }
}
