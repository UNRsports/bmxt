/**
 * EN: MOVE-mode destination = insert *slot between tabs*, not “onto” a tab row.
 * JA: MOVE モードの移動先はタブ行そのものではなく、タブとタブの間の挿入スロット。
 *
 * Mapping (↑↓ still walks visible rows):
 * - tab row → gap immediately above that tab (`--before-tab`)
 * - group row → gap above the first tab in that group (join group); else end of group
 * - window row → gap after the last tab in that window (append)
 */

import type { TabPickerRow } from "./picker-rows.ts"
import {
  asReplyRecord,
  pickerSelection,
  PickerSelectionReplyError,
  replyInt,
  replyIntOrNull
} from "./picker-selection-core.ts"

export type MoveInsertMarker = {
  /** Index into full `rows` (same as row-list `i`). */
  rowIndex: number
  place: "before" | "after"
}

export type MoveInsertSlot = {
  windowId: number
  /** Insert immediately before this tab; `null` = end of window. */
  beforeTabId: number | null
  /** Join after move; `null` with `ungroup:false` = leave membership unchanged. */
  groupId: number | null
  ungroup: boolean
  marker: MoveInsertMarker
}

export type ResolveMoveInsertSlotOptions = {
  headerDestMode?: boolean
}

/**
 * EN: Insert slot for the highlighted move destination (decided in Rust `tabs_picker::selection`).
 * JA: 移動先として強調中の行の挿入位置（判断は Rust `tabs_picker::selection`）。
 */
export function resolveMoveInsertSlot(
  rows: readonly TabPickerRow[],
  visibleRowIndices: readonly number[],
  moveDestHi: number,
  options?: ResolveMoveInsertSlotOptions
): MoveInsertSlot | null {
  if (!Number.isSafeInteger(moveDestHi)) {
    return null
  }
  const value = pickerSelection(rows, {
    op: "insertSlot",
    visible: visibleRowIndices,
    destHi: moveDestHi,
    headerDest: options?.headerDestMode === true
  })
  if (value === null) {
    return null
  }
  const o = asReplyRecord(value, "slot")
  const marker = asReplyRecord(o.marker, "marker")
  const place = marker.place
  if (place !== "before" && place !== "after") {
    throw new PickerSelectionReplyError("marker.place")
  }
  if (typeof o.ungroup !== "boolean") {
    throw new PickerSelectionReplyError("ungroup")
  }
  return {
    windowId: replyInt(o.windowId, "windowId"),
    beforeTabId: replyIntOrNull(o.beforeTabId, "beforeTabId"),
    groupId: replyIntOrNull(o.groupId, "groupId"),
    ungroup: o.ungroup,
    marker: { rowIndex: replyInt(marker.rowIndex, "marker.rowIndex"), place }
  }
}

export function moveInsertMarkerAt(
  slot: MoveInsertSlot | null,
  rowIndex: number,
  place: "before" | "after"
): boolean {
  if (slot === null) {
    return false
  }
  return slot.marker.rowIndex === rowIndex && slot.marker.place === place
}

/**
 * EN: When `--before-tab` points at a tab that is itself being moved, the effect drops
 *     that id from movers and the insert index collapses. Walk forward in picker order
 *     within the same window to the next non-moving tab; if none, append (`null`).
 * JA: 移動対象自身が `--before-tab` だと effect 側で除外され挿入が崩れる。
 *     同一ウィンドウで picker 順の次の非移動タブへずらす。無ければ末尾（`null`）。
 */
/**
 * EN: `beforeTabId`, or the next tab in its window that is not moving (decided in Rust).
 * JA: `beforeTabId`、または同じウィンドウで移動しない次のタブ（判断は Rust）。
 */
export function resolveBeforeTabIdOutsideMovers(
  rows: readonly TabPickerRow[],
  beforeTabId: number | null,
  movingTabIds: readonly number[]
): number | null {
  if (beforeTabId === null) {
    return null
  }
  const moving = movingTabIds.filter((id) => Number.isSafeInteger(id))
  const value = pickerSelection(rows, { op: "beforeOutsideMovers", beforeTabId, moving })
  return replyIntOrNull(value, "beforeTabId")
}
