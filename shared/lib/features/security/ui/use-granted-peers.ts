/**
 * EN: React views of the grants that let changes run without asking (todo §49).
 * JA: 変更を確認なしで通す許可の React 向け表示（todo §49）。
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import type { SessionGrantsSnapshot } from "../hold/session-grant-view.ts"
import { getSessionGrantStore } from "../runtime.ts"
import { subscribeVaultChanges } from "../vault/vault-store.ts"
import {
  loadWindowGrants,
  subscribeWindowGrants,
  type WindowGrantMap
} from "../window-grant/window-grant-store.ts"

/** EN: `setTimeout` fires at once beyond this delay. */
const MAX_TIMER_MS = 2_147_483_647

export function useSessionGrants(): SessionGrantsSnapshot {
  const store = getSessionGrantStore()
  return useSyncExternalStore(store.subscribe, store.get)
}

/** EN: Device ids covered by a prompt session grant or a time-limited allow. */
export function useGrantedPeers(): ReadonlySet<string> {
  const sessions = useSessionGrants()
  const [windows, setWindows] = useState<WindowGrantMap>({})
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let cancelled = false
    let latest = 0
    const reload = (): void => {
      latest += 1
      const mine = latest
      loadWindowGrants().then(
        (grants) => {
          if (!cancelled && mine === latest) {
            setWindows(grants)
          }
        },
        () => {
          if (!cancelled && mine === latest) {
            setWindows({})
          }
        }
      )
    }
    reload()
    const stopGrants = subscribeWindowGrants(reload)
    const stopVault = subscribeVaultChanges(reload)
    return () => {
      cancelled = true
      stopGrants()
      stopVault()
    }
  }, [revision])

  useEffect(() => {
    let next: number | null = null
    for (const grant of Object.values(windows)) {
      if (grant.expiresAtMs !== null && (next === null || grant.expiresAtMs < next)) {
        next = grant.expiresAtMs
      }
    }
    if (next === null) {
      return
    }
    const delay = Math.min(MAX_TIMER_MS, Math.max(0, next - Date.now()) + 20)
    const timer = setTimeout(() => {
      setRevision((n) => n + 1)
    }, delay)
    return () => {
      clearTimeout(timer)
    }
  }, [windows])

  return useMemo(() => {
    const ids = new Set<string>(Object.keys(windows))
    for (const grant of sessions.grants) {
      ids.add(grant.deviceId)
    }
    return ids
  }, [windows, sessions])
}
