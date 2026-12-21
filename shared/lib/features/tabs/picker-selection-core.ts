/**
 * EN: Bridge to Rust tab picker selection decisions (`bmxt_core::tabs_picker::selection`, todo §38.K-6).
 *     Rows are projected to the fields Rust reads; the reply shape is checked (fail closed).
 * JA: タブ picker の選択後の判断（`bmxt_core::tabs_picker::selection`、todo §38.K-6）への橋。
 *     行は Rust が読む項目だけに絞り、返答の形を確かめる（崩れていれば例外）。
 */

import { wasmTabsPickerSelection } from "../bmxt-core/wasm-host.ts"
import type { TabPickerRow } from "./picker-rows.ts"

export type PickerSelectionRequest =
  | { op: "insertSlot"; visible: readonly number[]; destHi: number; headerDest: boolean }
  | { op: "beforeOutsideMovers"; beforeTabId: number; moving: readonly number[] }
  | { op: "classify"; tabIds: readonly number[]; windowIds: readonly number[] }
  | { op: "familyDest"; visible: readonly number[]; destHi: number }
  | {
      op: "pullDest"
      visible: readonly number[]
      destHi: number
      headerDest: boolean
      tabIds: readonly number[]
      windowIds: readonly number[]
    }

export class PickerSelectionReplyError extends Error {
  constructor(detail: string) {
    super(`tabs_picker_selection: unexpected reply (${detail})`)
    this.name = "PickerSelectionReplyError"
  }
}

function projectRow(row: TabPickerRow): Record<string, unknown> {
  if (row.kind === "tab") {
    return {
      kind: row.kind,
      windowId: row.windowId,
      groupId: row.groupId,
      tabId: row.tabId,
      deviceId: row.deviceId,
      remote: row.remote,
      peerTabId: row.peerTabId,
      peerWindowId: row.peerWindowId
    }
  }
  if (row.kind === "group") {
    return {
      kind: row.kind,
      windowId: row.windowId,
      groupId: row.groupId,
      deviceId: row.deviceId,
      remote: row.remote,
      peerWindowId: row.peerWindowId
    }
  }
  return {
    kind: row.kind,
    windowId: row.windowId,
    deviceId: row.deviceId,
    remote: row.remote,
    peerWindowId: row.peerWindowId
  }
}

function rowsJson(rows: readonly TabPickerRow[]): string {
  return JSON.stringify(rows.map(projectRow))
}

/** EN: Run one selection decision; returns the reply `value` (shape checked by the caller). */
export function pickerSelection(
  rows: readonly TabPickerRow[],
  request: PickerSelectionRequest
): unknown {
  const parsed: unknown = JSON.parse(wasmTabsPickerSelection(rowsJson(rows), JSON.stringify(request)))
  if (parsed === null || typeof parsed !== "object" || !("value" in parsed)) {
    throw new PickerSelectionReplyError(request.op)
  }
  return parsed.value
}

export function asReplyRecord(raw: unknown, field: string): Record<string, unknown> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new PickerSelectionReplyError(field)
  }
  return raw as Record<string, unknown>
}

export function replyInt(raw: unknown, field: string): number {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw)) {
    throw new PickerSelectionReplyError(field)
  }
  return raw
}

export function replyIntOrNull(raw: unknown, field: string): number | null {
  return raw === null ? null : replyInt(raw, field)
}

export function replyIntList(raw: unknown, field: string): number[] {
  if (!Array.isArray(raw)) {
    throw new PickerSelectionReplyError(field)
  }
  return raw.map((v: unknown) => replyInt(v, field))
}
