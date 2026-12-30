/** EN: Content-script channels for dom -list in-page work (semantic filter, path jump). */
/** JA: dom -list のページ内処理（意味論フィルタ・path ジャンプ）用 CS チャネル。 */

import { isDomSemanticKind, type DomSemanticKind } from "../dom/dom-semantic-kind.ts"
import type { DomShowMode } from "./injected-dom-show.ts"
import type { DomSemanticCaptureScope } from "./injected-dom-semantic-entries.ts"

export const DOM_SEMANTIC_ENTRIES_CHANNEL = "bmxt-dom-semantic-entries" as const

export const DOM_SCROLL_TO_PATH_CHANNEL = "bmxt-dom-scroll-to-path" as const

export const DOM_CLEAR_HIGHLIGHT_CHANNEL = "bmxt-dom-clear-highlight" as const

export const DOM_CLICK_LINK_PATH_CHANNEL = "bmxt-dom-click-link-path" as const

export const DOM_NAV_PATH_CHANNEL = "bmxt-dom-nav-path" as const

export const PAGE_SCROLL_CHANNEL = "bmxt-page-scroll" as const

export type DomSemanticEntriesPayload = {
  entries?: Array<{ line?: string; path?: number[] }>
  truncated?: boolean
}

export type DomSemanticEntriesRequest = {
  channel: typeof DOM_SEMANTIC_ENTRIES_CHANNEL
  mode: DomShowMode
  kind: DomSemanticKind
  scope?: DomSemanticCaptureScope
  showTag?: boolean
  emptyImageAltLabel?: string
}

export type DomScrollToPathRequest = {
  channel: typeof DOM_SCROLL_TO_PATH_CHANNEL
  path: number[]
  persist?: boolean
  /** EN: When true, scroll instantly so viewport capture can follow in the picker. */
  instant?: boolean
}

export type DomClearHighlightRequest = {
  channel: typeof DOM_CLEAR_HIGHLIGHT_CHANNEL
}

export type DomClickLinkPathRequest = {
  channel: typeof DOM_CLICK_LINK_PATH_CHANNEL
  path: number[]
}

export type DomScrollToPathResponse = { ok: boolean }

export type DomClearHighlightResponse = { ok: boolean }

export type DomClickLinkPathResponse = { ok: boolean }

export type DomNavPathAction = "click" | "move" | "type"

export type DomNavPathRequest = {
  channel: typeof DOM_NAV_PATH_CHANNEL
  action: DomNavPathAction
  path: number[]
  text?: string
}

export type DomNavPathResponse = { ok: boolean; reason?: string }

export type PageScrollRequest = {
  channel: typeof PAGE_SCROLL_CHANNEL
  direction: "up" | "down"
  selector: string
  stepVh: number
}

export type PageScrollResponse = {
  ok: boolean
  reason?: string
  position: number
  max: number
  atEdge: boolean
  moved: boolean
  target: string
}

export function isPageScrollRequest(raw: unknown): raw is PageScrollRequest {
  if (raw === null || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<PageScrollRequest>
  return (
    o.channel === PAGE_SCROLL_CHANNEL &&
    (o.direction === "up" || o.direction === "down") &&
    typeof o.selector === "string" &&
    o.selector.length <= 512 &&
    typeof o.stepVh === "number" &&
    Number.isInteger(o.stepVh) &&
    o.stepVh >= 1 &&
    o.stepVh <= 200
  )
}

function isDomShowMode(value: unknown): value is DomShowMode {
  return value === "html" || value === "react"
}

function isIntegerPath(value: unknown): value is number[] {
  if (!Array.isArray(value)) {
    return false
  }
  for (const seg of value) {
    if (!Number.isInteger(seg)) {
      return false
    }
  }
  return true
}

function isDomSemanticScope(value: unknown): value is DomSemanticCaptureScope {
  return value === "document" || value === "viewport"
}

export function isDomSemanticEntriesRequest(raw: unknown): raw is DomSemanticEntriesRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as DomSemanticEntriesRequest
  if (o.channel !== DOM_SEMANTIC_ENTRIES_CHANNEL || !isDomShowMode(o.mode) || !isDomSemanticKind(o.kind)) {
    return false
  }
  if (o.scope !== undefined && !isDomSemanticScope(o.scope)) {
    return false
  }
  if (o.showTag !== undefined && typeof o.showTag !== "boolean") {
    return false
  }
  if (o.emptyImageAltLabel !== undefined && typeof o.emptyImageAltLabel !== "string") {
    return false
  }
  return true
}

export function isDomScrollToPathRequest(raw: unknown): raw is DomScrollToPathRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as DomScrollToPathRequest
  if (o.persist !== undefined && typeof o.persist !== "boolean") {
    return false
  }
  if (o.instant !== undefined && typeof o.instant !== "boolean") {
    return false
  }
  return o.channel === DOM_SCROLL_TO_PATH_CHANNEL && isIntegerPath(o.path)
}

export function isDomClearHighlightRequest(raw: unknown): raw is DomClearHighlightRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  return (raw as DomClearHighlightRequest).channel === DOM_CLEAR_HIGHLIGHT_CHANNEL
}

export function isDomClickLinkPathRequest(raw: unknown): raw is DomClickLinkPathRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as DomClickLinkPathRequest
  return o.channel === DOM_CLICK_LINK_PATH_CHANNEL && isIntegerPath(o.path)
}

export function isDomNavPathRequest(raw: unknown): raw is DomNavPathRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as DomNavPathRequest
  if (o.channel !== DOM_NAV_PATH_CHANNEL || !isIntegerPath(o.path)) {
    return false
  }
  if (o.action !== "click" && o.action !== "move" && o.action !== "type") {
    return false
  }
  if (o.text !== undefined && typeof o.text !== "string") {
    return false
  }
  return true
}
