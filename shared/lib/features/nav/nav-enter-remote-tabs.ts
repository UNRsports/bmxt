/**
 * EN: Fetch a peer's tabs for the `nav -enter --device <id> --tab |` candidate slot.
 *     Short per-device cache so each keystroke does not issue a `tabs_list` RPC.
 * JA: `nav -enter --device <id> --tab |` 候補用に相手のタブを取得。打鍵ごとに `tabs_list` を投げないよう短時間キャッシュ。
 */

import { getSyncService } from "../sync/facade/sync-service.ts"
import type { NavEnterRemoteTabRow } from "./nav-enter-remote-completion.ts"

const CACHE_TTL_MS = 5000

type CacheEntry = {
  at: number
  rows: NavEnterRemoteTabRow[]
}

const cache = new Map<string, CacheEntry>()
const inFlight = new Map<string, Promise<NavEnterRemoteTabRow[]>>()

export async function listNavEnterRemoteTabRows(deviceId: string): Promise<NavEnterRemoteTabRow[]> {
  const id = deviceId.trim()
  if (id.length === 0) {
    return []
  }
  const hit = cache.get(id)
  if (hit !== undefined && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.rows
  }
  const pending = inFlight.get(id)
  if (pending !== undefined) {
    return pending
  }
  const promise = (async (): Promise<NavEnterRemoteTabRow[]> => {
    const result = await getSyncService().listRemoteTabs(id, true)
    if (!result.ok) {
      return []
    }
    const rows: NavEnterRemoteTabRow[] = []
    for (const row of result.rows) {
      if (row.kind !== "tab") {
        continue
      }
      rows.push({
        tabId: row.tabId,
        title: row.title,
        url: typeof row.url === "string" && row.url.length > 0 ? row.url : null
      })
    }
    cache.set(id, { at: Date.now(), rows })
    return rows
  })()
  inFlight.set(id, promise)
  try {
    return await promise
  } catch {
    return []
  } finally {
    inFlight.delete(id)
  }
}
