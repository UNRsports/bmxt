/**
 * EN: `<list> -list …` line → list match fields. Rust (`bmxt_core::list_line`, todo §38.K-6) reads
 *     the line; these wrappers only check the reply shape (fail closed on a malformed reply).
 * JA: `<list> -list …` の行 → 一覧の照合項目。行を読むのは Rust（`bmxt_core::list_line`、
 *     todo §38.K-6）。ここは返答の形だけを確かめる（形が崩れていれば例外）。
 */

import { wasmListMatch } from "../../bmxt-core/wasm-host.ts"
import type { DomListFlavor, DomPickerMode } from "../../dom/dom-picker-mode.ts"
import type { DeviceListScope } from "../../sync/bus/device-list-scope.ts"
import type { ListCommandId } from "./types.ts"

export type TabsListLineOptions = { showUrl: boolean; scope: DeviceListScope }
export type DomListLineOptions = {
  pickerMode: DomPickerMode
  flavor: DomListFlavor
  showTag: boolean
  pattern: string
}
export type SearchListLineOptions = {
  dispatchLine: string
  peerDispatchLine: string
  scope: DeviceListScope
}
export type BookmarkListLineOptions = { folderId: string | null; scope: DeviceListScope }
export type HistoryListLineOptions = { pattern: string; scope: DeviceListScope }
export type SessionListLineOptions = Record<string, never>
export type SettingListLineOptions = Record<string, never>

class ListMatchReplyError extends Error {
  constructor(detail: string) {
    super(`list_match: unexpected reply (${detail})`)
    this.name = "ListMatchReplyError"
  }
}

function asRecord(raw: unknown, field: string): Record<string, unknown> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ListMatchReplyError(field)
  }
  return raw as Record<string, unknown>
}

function text(raw: unknown, field: string): string {
  if (typeof raw !== "string") {
    throw new ListMatchReplyError(field)
  }
  return raw
}

function flag(raw: unknown, field: string): boolean {
  if (typeof raw !== "boolean") {
    throw new ListMatchReplyError(field)
  }
  return raw
}

function readScope(raw: unknown): DeviceListScope {
  const o = asRecord(raw, "scope")
  if (o.kind === "local") {
    return { kind: "local" }
  }
  if (o.kind === "peers") {
    return { kind: "peers" }
  }
  if (o.kind === "device") {
    return { kind: "device", deviceId: text(o.deviceId, "scope.deviceId") }
  }
  throw new ListMatchReplyError("scope.kind")
}

function rustMatch(
  listId: ListCommandId,
  line: string,
  mode: "plain" | "picker",
  showUrl: boolean
): Record<string, unknown> | null {
  const parsed: unknown = JSON.parse(wasmListMatch(listId, line, mode, showUrl))
  if (parsed === null) {
    return null
  }
  return asRecord(parsed, listId)
}

function readTabs(o: Record<string, unknown>): TabsListLineOptions {
  return { showUrl: flag(o.showUrl, "showUrl"), scope: readScope(o.scope) }
}

function readDom(o: Record<string, unknown>): DomListLineOptions {
  const pickerMode = o.pickerMode
  const flavor = o.flavor
  if (pickerMode !== "normal" && pickerMode !== "with") {
    throw new ListMatchReplyError("pickerMode")
  }
  if (flavor !== "--html" && flavor !== "--react") {
    throw new ListMatchReplyError("flavor")
  }
  return {
    pickerMode,
    flavor,
    showTag: flag(o.showTag, "showTag"),
    pattern: text(o.pattern, "pattern")
  }
}

function readSearch(o: Record<string, unknown>): SearchListLineOptions {
  return {
    dispatchLine: text(o.dispatchLine, "dispatchLine"),
    peerDispatchLine: text(o.peerDispatchLine, "peerDispatchLine"),
    scope: readScope(o.scope)
  }
}

function readBookmark(o: Record<string, unknown>): BookmarkListLineOptions {
  return {
    folderId: o.folderId === null ? null : text(o.folderId, "folderId"),
    scope: readScope(o.scope)
  }
}

function readHistory(o: Record<string, unknown>): HistoryListLineOptions {
  return { pattern: text(o.pattern, "pattern"), scope: readScope(o.scope) }
}

function readEmpty(o: Record<string, unknown>): Record<string, never> {
  if (Object.keys(o).length > 0) {
    throw new ListMatchReplyError("empty")
  }
  return {}
}

export function parseTabsListLine(line: string): TabsListLineOptions | null {
  const o = rustMatch("tabs", line, "plain", false)
  return o === null ? null : readTabs(o)
}

export function parseDomListLine(line: string): DomListLineOptions | null {
  const o = rustMatch("dom", line, "plain", false)
  return o === null ? null : readDom(o)
}

export function parseSearchListLine(line: string): SearchListLineOptions | null {
  const o = rustMatch("search", line, "plain", false)
  return o === null ? null : readSearch(o)
}

export function parseBookmarkListLine(line: string): BookmarkListLineOptions | null {
  const o = rustMatch("bookmark", line, "plain", false)
  return o === null ? null : readBookmark(o)
}

export function parseHistoryListLine(line: string): HistoryListLineOptions | null {
  const o = rustMatch("history", line, "plain", false)
  return o === null ? null : readHistory(o)
}

export function parseSessionListLine(line: string): SessionListLineOptions | null {
  const o = rustMatch("session", line, "plain", false)
  return o === null ? null : readEmpty(o)
}

export function parseSettingListLine(line: string): SettingListLineOptions | null {
  const o = rustMatch("setting", line, "plain", false)
  return o === null ? null : readEmpty(o)
}

/**
 * EN: Match for a `list_plain` / `list_picker` UiAction. Picker tabs keep the UiAction `-url` flag
 *     and fall back to the local scope (decided in Rust).
 * JA: `list_plain` / `list_picker` UiAction の照合項目。picker の tabs は UiAction の `-url` を
 *     引き継ぎ、読めない行は自端末扱い（判断は Rust）。
 */
export function listMatchForUiAction(
  listId: ListCommandId,
  line: string,
  mode: "plain" | "picker",
  showUrl: boolean
): unknown {
  const o = rustMatch(listId, line, mode, showUrl)
  if (o === null) {
    return null
  }
  switch (listId) {
    case "tabs":
      return readTabs(o)
    case "dom":
      return readDom(o)
    case "search":
      return readSearch(o)
    case "bookmark":
      return readBookmark(o)
    case "history":
      return readHistory(o)
    case "session":
    case "setting":
      return readEmpty(o)
    default: {
      const exhaustive: never = listId
      throw new ListMatchReplyError(String(exhaustive))
    }
  }
}
