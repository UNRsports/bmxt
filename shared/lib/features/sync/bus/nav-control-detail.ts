/**
 * EN: Optional overlay detail carried by `nav_control_result` (feature `nav_result_typing`).
 *     Mirrors the subset of the local NavInjectResult a remote driver needs to enter typing.
 * JA: `nav_control_result` が運ぶ任意の overlay 詳細（feature `nav_result_typing`）。
 */

import type { SyncBusCommand } from "../types"
import { clipUtf8, toWellFormedText } from "../../format/utf8-text.ts"
import { NAV_TEXT_MAX_BYTES } from "../wire/wire.gen.ts"

type NavControlResultMessage = Extract<SyncBusCommand, { type: "nav_control_result" }>

export type SyncNavControlDetail = Pick<
  NavControlResultMessage,
  | "editableFocused"
  | "typingMultiline"
  | "initialValue"
  | "targetLabel"
  | "pageOrigin"
  | "activatedKind"
  | "activateError"
  | "jumpMatchCount"
  | "jumpMatchIndex"
  | "selectedPath"
>

export type SyncNavControlOutcome = {
  ok: boolean
  detail: string | null
  /** EN: Null when the peer omitted all detail fields (older peers / failures). */
  extra: SyncNavControlDetail | null
}

/** EN: Local overlay result fields that may cross the wire (shape of NavInjectResult ok branch). */
export type LocalNavDetailSource = {
  editableFocused?: boolean
  typingMultiline?: boolean
  initialValue?: string
  targetLabel?: string
  pageOrigin?: string
  activatedKind?: string
  activateError?: string
  jumpMatchCount?: number
  jumpMatchIndex?: number
  selectedPath?: number[]
}

/** EN: Manifest limits of `nav_control_result` (UTF-8 bytes, §6.3). */
const NAV_LABEL_MAX_BYTES = 1536
const NAV_KIND_MAX_BYTES = 192

function clip(value: string | undefined, maxBytes: number): string | undefined {
  if (value === undefined) {
    return undefined
  }
  return clipUtf8(toWellFormedText(value), maxBytes)
}

function u32OrUndefined(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isInteger(value) || value < 0) {
    return undefined
  }
  return value
}

/** EN: Build wire-safe detail (clipped to manifest limits) from a local overlay result. */
export function navDetailFromLocal(source: LocalNavDetailSource): SyncNavControlDetail {
  const path = Array.isArray(source.selectedPath)
    ? source.selectedPath.filter((seg) => Number.isSafeInteger(seg)).slice(0, 128)
    : undefined
  return {
    editableFocused: source.editableFocused,
    typingMultiline: source.typingMultiline,
    initialValue: clip(source.initialValue, NAV_TEXT_MAX_BYTES),
    targetLabel: clip(source.targetLabel, NAV_LABEL_MAX_BYTES),
    pageOrigin: clip(source.pageOrigin, NAV_LABEL_MAX_BYTES),
    activatedKind: clip(source.activatedKind, NAV_KIND_MAX_BYTES),
    activateError: clip(source.activateError, NAV_LABEL_MAX_BYTES),
    jumpMatchCount: u32OrUndefined(source.jumpMatchCount),
    jumpMatchIndex: u32OrUndefined(source.jumpMatchIndex),
    selectedPath: path
  }
}

/** EN: Extract detail from an inbound result; null when no field is present. */
export function navDetailFromResult(message: NavControlResultMessage): SyncNavControlDetail | null {
  const detail: SyncNavControlDetail = {
    editableFocused: message.editableFocused,
    typingMultiline: message.typingMultiline,
    initialValue: message.initialValue,
    targetLabel: message.targetLabel,
    pageOrigin: message.pageOrigin,
    activatedKind: message.activatedKind,
    activateError: message.activateError,
    jumpMatchCount: message.jumpMatchCount,
    jumpMatchIndex: message.jumpMatchIndex,
    selectedPath: message.selectedPath
  }
  for (const value of Object.values(detail)) {
    if (value !== undefined) {
      return detail
    }
  }
  return null
}
