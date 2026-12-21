import type { SyncRemoteTabRow } from "../sync/types.ts"
import { parseOpenHttpUrl } from "../url/parse-open-http-url.ts"

export type PullSource = {
  peerTabId: number
  url: string
}

/**
 * EN: `tab -pull` — peer tab ids → http(s) URLs from the peer's own `tabs_list` (order of `tabIds`
 *     kept). Ids the peer does not list, and non-http(s) URLs, are counted as skipped.
 * JA: `tab -pull` — peer 自身の `tabs_list` から tabId → http(s) URL（`tabIds` の順を維持）。
 *     一覧に無い id と http(s) 以外の URL は skipped に数える。
 */
export function pullSourcesFromPeerRows(
  rows: readonly SyncRemoteTabRow[],
  tabIds: readonly number[]
): { sources: PullSource[]; skipped: number } {
  const urlByTab = new Map<number, string>()
  for (const row of rows) {
    if (row.kind === "tab") {
      urlByTab.set(row.tabId, row.url)
    }
  }
  const sources: PullSource[] = []
  let skipped = 0
  for (const peerTabId of tabIds) {
    const raw = urlByTab.get(peerTabId)
    const url = raw === undefined ? null : parseOpenHttpUrl(raw)
    if (url === null) {
      skipped += 1
      continue
    }
    sources.push({ peerTabId, url })
  }
  return { sources, skipped }
}
