import type { TabPickerRow } from "./picker-rows.ts"
import {
  asReplyRecord,
  pickerSelection,
  PickerSelectionReplyError,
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
