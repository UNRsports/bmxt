/**
 * EN: `chrome.tabs.group` / `chrome.tabs.ungroup` reject an empty tab ID list.
 *     Narrow `number[]` with this guard before calling them.
 * JA: `chrome.tabs.group` / `chrome.tabs.ungroup` は空のタブ ID 配列を受け付けない。
 *     呼び出し前にこのガードで `number[]` を絞り込む。
 */
export type NonEmptyTabIds = [number, ...number[]]

export function isNonEmptyTabIds(tabIds: number[]): tabIds is NonEmptyTabIds {
  return tabIds.length > 0
}
