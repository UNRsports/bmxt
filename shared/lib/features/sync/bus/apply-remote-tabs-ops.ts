import { clipUtf8, toWellFormedText } from "../../format/utf8-text.ts"
import type { SyncTabsOp } from "../types.ts"
import {
  callChromeTabGroupsUpdate,
  CHROME_TAB_GROUP_MACHINE_MESSAGES,
  groupTabsResilient
} from "../../tabs/controller/chrome-tab-groups.ts"
import { moveTabsContiguous } from "../../tabs/controller/move-tabs-contiguous.ts"
import { isNonEmptyTabIds } from "../../tabs/controller/non-empty-tab-ids.ts"
import { resolveMirrorBrowserWindowId } from "../../tabs/resolve-mirror-browser-window.ts"

const MAX_IDS = 200

function sanitizeIds(ids: readonly number[]): number[] {
  const out: number[] = []
  for (const id of ids) {
    if (!Number.isInteger(id) || id < 0) {
      continue
    }
    out.push(id)
    if (out.length >= MAX_IDS) {
      break
    }
  }
  return out
}

/**
 * EN: Apply a peer-requested tab mutation on this browser (IDs are local here).
 * JA: ピアからのタブ操作要求をこのブラウザの API で実行する（id はローカル）。
 */
export async function applyRemoteTabsOps(op: SyncTabsOp): Promise<{ ok: boolean; detail: string | null }> {
  try {
    if (op.kind === "move") {
      const tabIds = sanitizeIds(op.tabIds)
      if (tabIds.length === 0 || !Number.isInteger(op.windowId) || op.windowId < 0) {
        return { ok: false, detail: "bad_move_args" }
      }
      let index = Number.isInteger(op.index) ? op.index : -1
      let destWindowId = op.windowId
      if (
        op.beforeTabId !== null &&
        Number.isInteger(op.beforeTabId) &&
        op.beforeTabId >= 0
      ) {
        try {
          const dest = await chrome.tabs.get(op.beforeTabId)
          if (typeof dest.index === "number") {
            index = dest.index
          }
          if (typeof dest.windowId === "number") {
            destWindowId = dest.windowId
          }
        } catch {
          index = -1
        }
      }
      const moved = await moveTabsContiguous(
        tabIds,
        destWindowId,
        index,
        op.beforeTabId !== null &&
          Number.isInteger(op.beforeTabId) &&
          op.beforeTabId >= 0
          ? { beforeTabId: op.beforeTabId }
          : undefined
      )
      if (!isNonEmptyTabIds(moved)) {
        return { ok: false, detail: "no_tabs_moved" }
      }
      if (op.groupAfter && op.groupId !== null && Number.isInteger(op.groupId) && op.groupId >= 0) {
        await chrome.tabs.group({ groupId: op.groupId, tabIds: moved })
      } else if (op.ungroup) {
        await chrome.tabs.ungroup(moved)
      }
      return { ok: true, detail: null }
    }
    if (op.kind === "activate") {
      if (!Number.isInteger(op.tabId) || op.tabId < 0) {
        return { ok: false, detail: "bad_activate_args" }
      }
      const tab = await chrome.tabs.get(op.tabId)
      await chrome.tabs.update(op.tabId, { active: true })
      // EN: focusWindow defaults true when omitted (legacy wire). False keeps OS focus on CLI TTY.
      const focusWindow = op.focusWindow !== false
      if (focusWindow) {
        const windowId =
          typeof tab.windowId === "number" && tab.windowId >= 0
            ? tab.windowId
            : op.windowId
        if (Number.isInteger(windowId) && windowId >= 0) {
          await chrome.windows.update(windowId, { focused: true })
        }
      }
      return { ok: true, detail: null }
    }
    if (op.kind === "close_tabs") {
      const tabIds = sanitizeIds(op.tabIds)
      if (tabIds.length === 0) {
        return { ok: false, detail: "no_tabs" }
      }
      await chrome.tabs.remove(tabIds)
      return { ok: true, detail: null }
    }
    if (op.kind === "close_windows") {
      const windowIds = sanitizeIds(op.windowIds)
      if (windowIds.length === 0) {
        return { ok: false, detail: "no_windows" }
      }
      await Promise.all(windowIds.map((wid) => chrome.windows.remove(wid)))
      return { ok: true, detail: null }
    }
    if (op.kind === "close_group") {
      if (!Number.isInteger(op.groupId) || op.groupId < 0) {
        return { ok: false, detail: "bad_group" }
      }
      const tabs = await chrome.tabs.query({ groupId: op.groupId })
      const tabIds = tabs
        .map((t) => t.id)
        .filter((id): id is number => typeof id === "number" && id >= 0)
      if (tabIds.length === 0) {
        return { ok: false, detail: "empty_group" }
      }
      await chrome.tabs.remove(tabIds)
      return { ok: true, detail: `closed=${tabIds.length}` }
    }
    if (op.kind === "reload") {
      const tabIds = sanitizeIds(op.tabIds)
      if (tabIds.length === 0) {
        return { ok: false, detail: "no_tabs" }
      }
      await Promise.all(tabIds.map((tabId) => chrome.tabs.reload(tabId)))
      return { ok: true, detail: null }
    }
    if (op.kind === "pin") {
      const tabIds = sanitizeIds(op.tabIds)
      if (tabIds.length === 0 || typeof op.pinned !== "boolean") {
        return { ok: false, detail: "bad_pin_args" }
      }
      const pinned = op.pinned
      await Promise.all(tabIds.map((tabId) => chrome.tabs.update(tabId, { pinned })))
      return { ok: true, detail: null }
    }
    if (op.kind === "focus_window") {
      if (!Number.isInteger(op.windowId) || op.windowId < 0) {
        return { ok: false, detail: "bad_window" }
      }
      await chrome.windows.update(op.windowId, { focused: true })
      return { ok: true, detail: null }
    }
    if (op.kind === "create_tab") {
      const props: chrome.tabs.CreateProperties = { active: op.active === true }
      if (op.windowId !== null && Number.isInteger(op.windowId) && op.windowId >= 0) {
        props.windowId = op.windowId
      } else {
        // EN: Peer handlers run in bmxt.html — bare create would target that popup.
        // JA: peer 処理は bmxt.html 上。window 省略の create は端末 popup に落ちる。
        const mirrorId = await resolveMirrorBrowserWindowId()
        if (mirrorId !== undefined) {
          props.windowId = mirrorId
        }
      }
      if (typeof op.url === "string" && op.url.trim().length > 0) {
        props.url = op.url.trim()
      }
      const tab = await chrome.tabs.create(props)
      if (tab.id === undefined) {
        return { ok: false, detail: "create_failed" }
      }
      if (op.active === true && typeof tab.windowId === "number") {
        await chrome.windows.update(tab.windowId, { focused: true })
      }
      return { ok: true, detail: `tabId=${tab.id}` }
    }
    if (op.kind === "group_add") {
      const tabIds = sanitizeIds(op.tabIds)
      if (!isNonEmptyTabIds(tabIds) || !Number.isInteger(op.groupId) || op.groupId < 0) {
        return { ok: false, detail: "bad_group_add" }
      }
      await chrome.tabs.group({ groupId: op.groupId, tabIds })
      return { ok: true, detail: null }
    }
    if (op.kind === "group_new") {
      const tabIds = sanitizeIds(op.tabIds)
      if (tabIds.length === 0) {
        return { ok: false, detail: "no_tabs" }
      }
      // EN: Do not call tabs.group({ tabIds }) alone — in the prompt window that makes
      //     "current window" = BMXt popup (Firefox moves tabs there; Chrome errors).
      // JA: tabIds だけの tabs.group は禁止。プロンプト窓では current=BMXt popup になり
      //     Firefox はタブを吸い寄せ、Chrome は grouping not supported になる。
      // EN: Machine messages only — static import stays free of tabs.json (Node unit-safe).
      // JA: 機械向けメッセージのみ。静的 import でも tabs.json を引かない（Node unit 安全）。
      const groupId = await groupTabsResilient(tabIds, CHROME_TAB_GROUP_MACHINE_MESSAGES)
      const update: chrome.tabGroups.UpdateProperties = {}
      const title = typeof op.title === "string" ? op.title.trim() : ""
      const color = typeof op.color === "string" ? op.color.trim() : ""
      if (title.length > 0) {
        update.title = title
      }
      if (color.length > 0) {
        update.color = color as chrome.tabGroups.UpdateProperties["color"]
      }
      if (Object.keys(update).length > 0) {
        await callChromeTabGroupsUpdate(groupId, update)
      }
      return { ok: true, detail: `groupId=${groupId}` }
    }
    if (op.kind === "new_window") {
      const tabIds = sanitizeIds(op.tabIds)
      const groupIds = sanitizeIds(op.groupIds)
      if (tabIds.length === 0 && groupIds.length === 0) {
        return { ok: false, detail: "no_tabs" }
      }
      const created = await chrome.windows.create({ focused: true })
      const newWinId = created.id
      if (newWinId === undefined) {
        return { ok: false, detail: "window_create_failed" }
      }
      if (groupIds.length > 0) {
        for (const gid of groupIds) {
          await chrome.tabGroups.move(gid, { windowId: newWinId, index: -1 })
        }
      }
      if (tabIds.length > 0) {
        await chrome.tabs.move(tabIds, { windowId: newWinId, index: -1 })
      }
      return { ok: true, detail: `windowId=${newWinId}` }
    }
    const _exhaustive: never = op
    return { ok: false, detail: `unknown_op:${JSON.stringify(_exhaustive)}` }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: clipUtf8(toWellFormedText(message), 600) }
  }
}
