/**
 * EN: Chrome tabGroups helpers without i18n JSON imports (Node unit-safe).
 *     Callers pass localized or machine-oriented error strings.
 * JA: i18n JSON を引かない tabGroups ヘルパー（Node unit 安全）。
 *     エラー文は呼び出し側が locale 付き／機械向けで渡す。
 */

import { BMXT_WINDOW_ID_KEY } from "../../extension-storage/keys.ts"
import { isNonEmptyTabIds, type NonEmptyTabIds } from "./non-empty-tab-ids.ts"

const GROUPING_NOT_SUPPORTED_MESSAGE = "Grouping is not supported by tabs in this window."

/** EN: User- or machine-facing strings for create-group failure paths. */
export type ChromeTabGroupErrorMessages = {
  windowOpenFailed: string
  tabIdMissing: string
}

/**
 * EN: Stable codes for peer/logs — keeps `apply-remote-tabs-ops` free of tabs.json.
 * JA: ピア／ログ向け固定コード。`apply-remote-tabs-ops` が tabs.json に依存しない。
 */
export const CHROME_TAB_GROUP_MACHINE_MESSAGES: ChromeTabGroupErrorMessages = {
  windowOpenFailed: "window_open_failed",
  tabIdMissing: "tab_id_missing"
}

function readChromeLastError(): Error | null {
  const err = chrome.runtime.lastError
  if (!err) {
    return null
  }
  return new Error(err.message)
}

export function isGroupingNotSupportedError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : String(err)
  return message.includes(GROUPING_NOT_SUPPORTED_MESSAGE)
}

export async function callChromeTabsGroup(
  options: chrome.tabs.GroupOptions
): Promise<number> {
  return new Promise((resolve, reject) => {
    chrome.tabs.group(options, (groupId) => {
      const err = readChromeLastError()
      if (err) {
        reject(err)
        return
      }
      if (typeof groupId !== "number") {
        reject(new Error("tabs.group returned no group id"))
        return
      }
      resolve(groupId)
    })
  })
}

export async function callChromeTabGroupsUpdate(
  groupId: number,
  updateProperties: chrome.tabGroups.UpdateProperties
): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.tabGroups.update(groupId, updateProperties, () => {
      const err = readChromeLastError()
      if (err) {
        reject(err)
        return
      }
      resolve()
    })
  })
}

async function readBmxtWindowId(): Promise<number | undefined> {
  const r = await chrome.storage.local.get(BMXT_WINDOW_ID_KEY)
  const id = r[BMXT_WINDOW_ID_KEY]
  return typeof id === "number" && Number.isInteger(id) ? id : undefined
}

async function findGroupableTargetWindowId(
  sourceWindowId: number | undefined,
  messages: ChromeTabGroupErrorMessages
): Promise<number> {
  const bmxtWinId = await readBmxtWindowId()
  const normalWins = await chrome.windows.getAll({ windowTypes: ["normal"] })

  const isEligible = (winId: number | undefined): winId is number =>
    winId !== undefined && winId !== sourceWindowId && winId !== bmxtWinId

  for (const win of normalWins) {
    if (!isEligible(win.id)) {
      continue
    }
    const groups = await chrome.tabGroups.query({ windowId: win.id })
    if (groups.length > 0) {
      return win.id
    }
  }

  for (const win of normalWins) {
    if (isEligible(win.id)) {
      return win.id
    }
  }

  const created = await chrome.windows.create({ focused: true, type: "normal" })
  const wid = created.id
  if (wid === undefined) {
    throw new Error(messages.windowOpenFailed)
  }
  return wid
}

export type RelocatedTabs = {
  tabIds: NonEmptyTabIds
  windowId: number
}

export async function relocateTabsToGroupableWindow(
  tabIds: number[],
  messages: ChromeTabGroupErrorMessages,
  sourceWindowId?: number
): Promise<RelocatedTabs> {
  const targetWinId = await findGroupableTargetWindowId(sourceWindowId, messages)
  const moved = await chrome.tabs.move(tabIds, { windowId: targetWinId, index: -1 })
  const relocated = moved.map((tab) => tab.id).filter((id): id is number => id !== undefined)
  if (relocated.length !== tabIds.length) {
    throw new Error(messages.tabIdMissing)
  }
  if (!isNonEmptyTabIds(relocated)) {
    throw new Error(messages.tabIdMissing)
  }
  return { tabIds: relocated, windowId: targetWinId }
}

function newGroupInWindowOptions(
  tabIds: NonEmptyTabIds,
  windowId: number
): chrome.tabs.GroupOptions {
  return {
    tabIds,
    createProperties: { windowId }
  }
}

async function resolveTabWindowId(tabIds: number[]): Promise<number | undefined> {
  const firstId = tabIds[0]
  if (firstId === undefined) {
    return undefined
  }
  const tab = await chrome.tabs.get(firstId).catch(() => undefined)
  return tab?.windowId
}

export async function groupTabsResilient(
  tabIds: number[],
  messages: ChromeTabGroupErrorMessages,
  sourceWindowId?: number
): Promise<number> {
  if (!isNonEmptyTabIds(tabIds)) {
    throw new Error(messages.tabIdMissing)
  }
  const windowId = sourceWindowId ?? (await resolveTabWindowId(tabIds))

  if (windowId !== undefined) {
    try {
      return await callChromeTabsGroup(newGroupInWindowOptions(tabIds, windowId))
    } catch (err) {
      if (!isGroupingNotSupportedError(err)) {
        throw err
      }
    }
  }

  const relocated = await relocateTabsToGroupableWindow(tabIds, messages, sourceWindowId)
  return await callChromeTabsGroup(newGroupInWindowOptions(relocated.tabIds, relocated.windowId))
}
