import type { TabPickerRow } from "./picker-rows.ts"
import {
  asReplyRecord,
  pickerSelection,
  PickerSelectionReplyError,
  replyInt,
  replyIntList,
  replyIntOrNull
} from "./picker-selection-core.ts"

export type FamilySendDestination = {
  deviceId: string
  /** EN: Peer-local window id when the move target names a window/tab/group. */
  peerWindowId: number | null
}

/**
 * EN: Resolve a visible move destination row as a Family send target (remote only).
 * JA: 可視の移動先行がリモートなら Family 送信先として解決する。
 */
export function resolveFamilySendDestination(
  rows: readonly TabPickerRow[],
  visibleRowIndices: readonly number[],
  moveDestHi: number
): FamilySendDestination | null {
  if (!Number.isSafeInteger(moveDestHi)) {
    return null
  }
  const value = pickerSelection(rows, {
    op: "familyDest",
    visible: visibleRowIndices,
    destHi: moveDestHi
  })
  if (value === null) {
    return null
  }
  const o = asReplyRecord(value, "familyDest")
  if (typeof o.deviceId !== "string") {
    throw new PickerSelectionReplyError("deviceId")
  }
  return { deviceId: o.deviceId, peerWindowId: replyIntOrNull(o.peerWindowId, "peerWindowId") }
}

export type FamilyPullDestination = {
  deviceId: string
  /** EN: Picker tab ids of the selected peer tabs (rows carry their URLs). */
  tabIds: number[]
  /** EN: Peer-local tab ids, for an explicit `--close` only. */
  peerTabIds: number[]
  windowId: number
  beforeTabId: number | null
  groupId: number | null
  ungroup: boolean
}

/**
 * EN: Selected tabs on one peer + a local destination row → pull (open here). Decided by Rust.
 * JA: 選択タブが 1 台の peer 上 + 移動先行がローカル → 取り込み（ここに開く）。判断は Rust。
 */
export function resolveFamilyPullDestination(
  rows: readonly TabPickerRow[],
  visibleRowIndices: readonly number[],
  moveDestHi: number,
  headerDest: boolean,
  tabIds: readonly number[],
  windowIds: readonly number[]
): FamilyPullDestination | null {
  if (!Number.isSafeInteger(moveDestHi)) {
    return null
  }
  const value = pickerSelection(rows, {
    op: "pullDest",
    visible: visibleRowIndices,
    destHi: moveDestHi,
    headerDest,
    tabIds,
    windowIds
  })
  if (value === null) {
    return null
  }
  const o = asReplyRecord(value, "pullDest")
  if (typeof o.deviceId !== "string") {
    throw new PickerSelectionReplyError("deviceId")
  }
  if (typeof o.ungroup !== "boolean") {
    throw new PickerSelectionReplyError("ungroup")
  }
  return {
    deviceId: o.deviceId,
    tabIds: replyIntList(o.tabIds, "tabIds"),
    peerTabIds: replyIntList(o.peerTabIds, "peerTabIds"),
    windowId: replyInt(o.windowId, "windowId"),
    beforeTabId: replyIntOrNull(o.beforeTabId, "beforeTabId"),
    groupId: replyIntOrNull(o.groupId, "groupId"),
    ungroup: o.ungroup
  }
}
