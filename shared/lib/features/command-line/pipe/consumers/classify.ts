/**
 * EN: Pipe RHS consumer classification via WASM (Rust SoT).
 * JA: パイプ右辺コンシューマ分類は WASM（Rust SoT）。
 */

import { wasmClassifyPipeConsumer } from "../../../bmxt-core/wasm-host.ts"

export type OpenPipeMode = "new_tab" | "new_window" | "into_window" | "into_group"

export type BookmarkSendMode = "open" | "save" | "both"

export type PipeConsumerClass =
  | { id: "picker" }
  | { id: "close" }
  | { id: "back" }
  | { id: "forward" }
  | { id: "reload" }
  | { id: "jump" }
  | { id: "new-window"; asGroupIds: number[] }
  | { id: "tab-send"; deviceId: string; closeAfter: boolean }
  | { id: "tab-pin"; pinned: boolean; deviceId: string }
  | {
      id: "open"
      mode: OpenPipeMode
      windowId?: number
      groupId?: number
    }
  | {
      id: "move"
      windowId: number
      groupId: number
      ungroup: boolean
      beforeTabId: number
      asGroupIds: number[]
    }
  | { id: "bookmark-remove" }
  | { id: "bookmark-add"; parentId: string | null; dupMode: string }
  | { id: "bookmark-move"; parentId: string; index: number | null }
  | {
      id: "bookmark-send"
      deviceId: string
      mode: BookmarkSendMode
      /** EN: Steps chosen by Rust for `mode`. */
      open: boolean
      save: boolean
      parentId: string | null
      groupTitle: string | null
    }
  | { id: "history-delete" }

const KNOWN_IDS = new Set([
  "picker",
  "close",
  "back",
  "forward",
  "reload",
  "jump",
  "new-window",
  "tab-send",
  "tab-pin",
  "open",
  "move",
  "bookmark-remove",
  "bookmark-add",
  "bookmark-move",
  "bookmark-send",
  "history-delete"
])

function isOpenMode(value: unknown): value is OpenPipeMode {
  return (
    value === "new_tab" ||
    value === "new_window" ||
    value === "into_window" ||
    value === "into_group"
  )
}

function parseAsGroupIds(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: number[] = []
  for (const item of value) {
    if (typeof item === "number" && Number.isFinite(item) && item >= 0) {
      out.push(item)
    }
  }
  return out
}

function parseClass(raw: unknown): PipeConsumerClass | null {
  if (raw === null || typeof raw !== "object") {
    return null
  }
  const o = raw as Record<string, unknown>
  const id = o.id
  if (typeof id !== "string" || !KNOWN_IDS.has(id)) {
    return null
  }
  switch (id) {
    case "picker":
    case "close":
    case "back":
    case "forward":
    case "reload":
    case "jump":
      return { id }
    case "new-window": {
      const asGroupIds = parseAsGroupIds(o.asGroupIds)
      return { id: "new-window", asGroupIds }
    }
    case "tab-send": {
      if (typeof o.deviceId !== "string" || typeof o.closeAfter !== "boolean") {
        return null
      }
      return { id: "tab-send", deviceId: o.deviceId, closeAfter: o.closeAfter }
    }
    case "tab-pin": {
      if (typeof o.pinned !== "boolean" || typeof o.deviceId !== "string") {
        return null
      }
      return { id: "tab-pin", pinned: o.pinned, deviceId: o.deviceId }
    }
    case "open": {
      if (!isOpenMode(o.mode)) {
        return null
      }
      return {
        id: "open",
        mode: o.mode,
        ...(typeof o.windowId === "number" ? { windowId: o.windowId } : {}),
        ...(typeof o.groupId === "number" ? { groupId: o.groupId } : {})
      }
    }
    case "move": {
      if (
        typeof o.windowId !== "number" ||
        typeof o.groupId !== "number" ||
        typeof o.ungroup !== "boolean"
      ) {
        return null
      }
      const beforeTabId =
        typeof o.beforeTabId === "number" && Number.isFinite(o.beforeTabId)
          ? o.beforeTabId
          : -1
      return {
        id: "move",
        windowId: o.windowId,
        groupId: o.groupId,
        ungroup: o.ungroup,
        beforeTabId,
        asGroupIds: parseAsGroupIds(o.asGroupIds)
      }
    }
    case "bookmark-remove":
      return { id: "bookmark-remove" }
    case "bookmark-add": {
      const parentId = typeof o.parentId === "string" ? o.parentId : null
      const dupMode = typeof o.dupMode === "string" ? o.dupMode : ""
      return { id: "bookmark-add", parentId, dupMode }
    }
    case "bookmark-move": {
      if (typeof o.parentId !== "string") {
        return null
      }
      const index = typeof o.index === "number" ? o.index : null
      return { id: "bookmark-move", parentId: o.parentId, index }
    }
    case "bookmark-send": {
      if (typeof o.deviceId !== "string") {
        return null
      }
      if (
        (o.mode !== "open" && o.mode !== "save" && o.mode !== "both") ||
        typeof o.open !== "boolean" ||
        typeof o.save !== "boolean"
      ) {
        return null
      }
      const parentId = typeof o.parentId === "string" ? o.parentId : null
      const groupTitle = typeof o.groupTitle === "string" ? o.groupTitle : null
      return {
        id: "bookmark-send",
        deviceId: o.deviceId,
        mode: o.mode,
        open: o.open,
        save: o.save,
        parentId,
        groupTitle
      }
    }
    case "history-delete":
      return { id: "history-delete" }
    default:
      return null
  }
}

/**
 * EN: Classify a pipe RHS segment (requires `ensureBmxtCore` / test helper). Rust decides; a
 *     segment Rust does not classify (or an unreadable reply) is not a consumer (fail closed).
 * JA: パイプ右辺を分類する（`ensureBmxtCore` / テストヘルパ必須）。判断は Rust。Rust が分類しない
 *     右辺（や読めない応答）はコンシューマではない（失敗で閉じる）。
 */
export function classifyPipeConsumer(segment: string): PipeConsumerClass | null {
  const raw = wasmClassifyPipeConsumer(segment)
  if (raw === "null" || raw.length === 0) {
    return null
  }
  try {
    return parseClass(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function pipeConsumerId(segment: string): string | null {
  const classified = classifyPipeConsumer(segment)
  return classified === null ? null : classified.id
}
