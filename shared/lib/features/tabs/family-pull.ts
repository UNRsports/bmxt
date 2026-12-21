/**
 * EN: Family pull (tab picker `move`, peer tabs → local slot). Opens the peer tabs' URLs here, at
 *     the slot Rust chose (`pullDest`). This module never closes anything: closing the peer tabs is
 *     a separate, explicit `close --device … --tab …` sent by the caller only on `move --close`
 *     (BMXT-WIRE §9.1).
 * JA: Family 取り込み（タブ picker の `move`、peer タブ → ローカルの位置）。peer タブの URL を
 *     Rust が選んだ位置（`pullDest`）に開く。このモジュールは何も閉じない。peer 側を閉じるのは
 *     `move --close` のときだけ呼び出し側が送る、別の明示コマンド `close --device … --tab …`
 *     （BMXT-WIRE §9.1）。
 */

import type { TabPickerRow } from "./picker-rows.ts"
import type { FamilyPullDestination } from "./resolve-family-send-dest.ts"
import { parseOpenHttpUrl } from "../url/parse-open-http-url.ts"

export type FamilyPullResult = {
  /** EN: Peer-local tab ids whose URL opened here (the only ids an explicit `--close` may name). */
  openedPeerTabIds: number[]
  openedCount: number
  /** EN: Tabs not opened (non-http(s) URL such as `about:` / `chrome://`, or create failure). */
  skippedCount: number
}

type PullSource = {
  url: string
  peerTabId: number
}

function pullSources(
  rows: readonly TabPickerRow[],
  dest: FamilyPullDestination
): { sources: PullSource[]; skipped: number } {
  const sources: PullSource[] = []
  let skipped = 0
  for (let i = 0; i < dest.tabIds.length; i += 1) {
    const pickerTabId = dest.tabIds[i]
    const peerTabId = dest.peerTabIds[i]
    const row = rows.find((r) => r.kind === "tab" && r.tabId === pickerTabId)
    if (row === undefined || row.kind !== "tab" || peerTabId === undefined) {
      skipped += 1
      continue
    }
    const url = parseOpenHttpUrl(row.url)
    if (url === null) {
      skipped += 1
      continue
    }
    sources.push({ url, peerTabId })
  }
  return { sources, skipped }
}

async function startIndex(beforeTabId: number | null): Promise<number | undefined> {
  if (beforeTabId === null) {
    return undefined
  }
  try {
    const tab = await chrome.tabs.get(beforeTabId)
    return tab.index
  } catch {
    return undefined
  }
}

async function placeInGroup(dest: FamilyPullDestination, created: number[]): Promise<void> {
  const [first, ...rest] = created
  if (first === undefined) {
    return
  }
  const tabIds: [number, ...number[]] = [first, ...rest]
  try {
    if (dest.groupId !== null && dest.groupId >= 0) {
      await chrome.tabs.group({ groupId: dest.groupId, tabIds })
      return
    }
    if (dest.ungroup) {
      await chrome.tabs.ungroup(tabIds)
    }
  } catch {
    /* EN: Tabs stay open where created; grouping is best effort. */
  }
}

/**
 * EN: Open the selected peer tabs locally (background tabs, order preserved).
 * JA: 選択した peer タブをローカルに開く（背面タブ · 順序維持）。
 */
export async function pullPeerTabsHere(
  rows: readonly TabPickerRow[],
  dest: FamilyPullDestination
): Promise<FamilyPullResult> {
  const { sources, skipped } = pullSources(rows, dest)
  let skippedCount = skipped
  const openedPeerTabIds: number[] = []
  const createdTabIds: number[] = []
  const firstIndex = await startIndex(dest.beforeTabId)
  for (const source of sources) {
    const props: chrome.tabs.CreateProperties = {
      windowId: dest.windowId,
      url: source.url,
      active: false
    }
    if (firstIndex !== undefined) {
      props.index = firstIndex + createdTabIds.length
    }
    try {
      const tab = await chrome.tabs.create(props)
      if (tab.id === undefined) {
        skippedCount += 1
        continue
      }
      createdTabIds.push(tab.id)
      openedPeerTabIds.push(source.peerTabId)
    } catch {
      skippedCount += 1
    }
  }
  await placeInGroup(dest, createdTabIds)
  return {
    openedPeerTabIds,
    openedCount: createdTabIds.length,
    skippedCount
  }
}
