/** EN: Run dom -list in-page work via the persistent content script (import-safe). */
/** JA: dom -list のページ内処理を常駐 CS 経由で実行（import 付きモジュール可）。 */

import type { DomSemanticKind } from "../dom/dom-semantic-kind.ts"
import { ensurePageContentScript } from "../page-scripting/ensure-content-script.ts"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url.ts"
import {
  DOM_CLEAR_HIGHLIGHT_CHANNEL,
  DOM_CLICK_LINK_PATH_CHANNEL,
  DOM_NAV_PATH_CHANNEL,
  PAGE_SCROLL_CHANNEL,
  DOM_SCROLL_TO_PATH_CHANNEL,
  DOM_SEMANTIC_ENTRIES_CHANNEL,
  type DomClearHighlightRequest,
  type DomClearHighlightResponse,
  type DomClickLinkPathRequest,
  type DomClickLinkPathResponse,
  type DomNavPathAction,
  type DomNavPathRequest,
  type DomNavPathResponse,
  type PageScrollRequest,
  type PageScrollResponse,
  type DomScrollToPathRequest,
  type DomScrollToPathResponse,
  type DomSemanticEntriesPayload,
  type DomSemanticEntriesRequest
} from "./dom-list-in-page-message.ts"
import type { DomSemanticCaptureScope } from "./injected-dom-semantic-entries.ts"
import type { DomShowMode } from "./injected-dom-show.ts"

async function tabUrlOk(tabId: number): Promise<boolean> {
  try {
    const tab = await chrome.tabs.get(tabId)
    return isScriptablePageUrl(tab.url)
  } catch {
    return false
  }
}

async function sendDomInPageMessage<TReq, TRes>(
  tabId: number,
  request: TReq
): Promise<TRes | null> {
  try {
    return await chrome.tabs.sendMessage<TReq, TRes>(tabId, request)
  } catch {
    /* content script missing — ensure and retry */
  }
  if (!(await ensurePageContentScript(tabId))) {
    return null
  }
  try {
    return await chrome.tabs.sendMessage<TReq, TRes>(tabId, request)
  } catch {
    return null
  }
}

/** EN: Semantic filter — content script only. */
export async function runDomSemanticEntriesOnTab(
  tabId: number,
  mode: DomShowMode,
  kind: DomSemanticKind,
  scope: DomSemanticCaptureScope = "viewport",
  showTag = false,
  emptyImageAltLabel = "no alt"
): Promise<DomSemanticEntriesPayload | null> {
  if (!(await tabUrlOk(tabId))) {
    return null
  }
  const request: DomSemanticEntriesRequest = {
    channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
    mode,
    kind,
    scope,
    showTag,
    emptyImageAltLabel
  }
  return sendDomInPageMessage<DomSemanticEntriesRequest, DomSemanticEntriesPayload>(tabId, request)
}

/** EN: Scroll/highlight a dom tree path — content script only. */
export async function runDomScrollToPathOnTab(
  tabId: number,
  path: readonly number[],
  options: { persistHighlight?: boolean; instantScroll?: boolean } = {}
): Promise<boolean> {
  if (!(await tabUrlOk(tabId))) {
    return false
  }
  const request: DomScrollToPathRequest = {
    channel: DOM_SCROLL_TO_PATH_CHANNEL,
    path: [...path],
    persist: options.persistHighlight === true,
    instant: options.instantScroll === true
  }
  const result = await sendDomInPageMessage<DomScrollToPathRequest, DomScrollToPathResponse>(
    tabId,
    request
  )
  return Boolean(result?.ok)
}

/** EN: Clear persisted dom picker outline — content script only. */
export async function runDomClearHighlightOnTab(tabId: number): Promise<void> {
  if (!(await tabUrlOk(tabId))) {
    return
  }
  const request: DomClearHighlightRequest = { channel: DOM_CLEAR_HIGHLIGHT_CHANNEL }
  await sendDomInPageMessage<DomClearHighlightRequest, DomClearHighlightResponse>(tabId, request)
}

/** EN: Activate a link at a dom tree path — content script only. */
export async function runDomClickLinkAtPathOnTab(
  tabId: number,
  path: readonly number[]
): Promise<boolean> {
  if (!(await tabUrlOk(tabId))) {
    return false
  }
  const request: DomClickLinkPathRequest = {
    channel: DOM_CLICK_LINK_PATH_CHANNEL,
    path: [...path]
  }
  const result = await sendDomInPageMessage<DomClickLinkPathRequest, DomClickLinkPathResponse>(
    tabId,
    request
  )
  return Boolean(result?.ok)
}

/** EN: Discrete nav path action (click / move / type) — content script only. */
export async function runDomNavPathOnTab(
  tabId: number,
  action: DomNavPathAction,
  path: readonly number[],
  text = ""
): Promise<DomNavPathResponse> {
  if (!(await tabUrlOk(tabId))) {
    return { ok: false, reason: "not_scriptable" }
  }
  const request: DomNavPathRequest = {
    channel: DOM_NAV_PATH_CHANNEL,
    action,
    path: [...path],
    ...(text.length > 0 ? { text } : {})
  }
  const result = await sendDomInPageMessage<DomNavPathRequest, DomNavPathResponse>(tabId, request)
  if (result === null) {
    return { ok: false, reason: "no_content_script" }
  }
  return result
}

/** EN: Scroll a page region — content script only. */
export async function runPageScrollOnTab(
  tabId: number,
  direction: "up" | "down",
  selector: string,
  stepVh: number
): Promise<PageScrollResponse> {
  if (!(await tabUrlOk(tabId))) {
    return {
      ok: false,
      reason: "not_scriptable",
      position: 0,
      max: 0,
      atEdge: false,
      moved: false,
      target: ""
    }
  }
  const request: PageScrollRequest = {
    channel: PAGE_SCROLL_CHANNEL,
    direction,
    selector,
    stepVh
  }
  const result = await sendDomInPageMessage<PageScrollRequest, PageScrollResponse>(tabId, request)
  if (result === null) {
    return {
      ok: false,
      reason: "no_content_script",
      position: 0,
      max: 0,
      atEdge: false,
      moved: false,
      target: ""
    }
  }
  return result
}
