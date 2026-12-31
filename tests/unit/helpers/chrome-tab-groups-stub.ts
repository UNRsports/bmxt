/**
 * EN: Snapshot unit tests import modules that read `chrome.tabGroups` at load time.
 *     Install the constant before those modules evaluate.
 * JA: snapshot の unit テストは、読み込み時に `chrome.tabGroups` を見るモジュールを import する。
 *     その評価より前に定数を置く。
 */

type ChromeTabGroupsHost = {
  chrome?: {
    tabGroups?: {
      TAB_GROUP_ID_NONE?: number
    }
  }
}

const root = globalThis as ChromeTabGroupsHost

if (root.chrome?.tabGroups?.TAB_GROUP_ID_NONE === undefined) {
  root.chrome = {
    tabGroups: {
      TAB_GROUP_ID_NONE: -1
    }
  }
}
