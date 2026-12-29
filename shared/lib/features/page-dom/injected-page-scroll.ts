/**
 * EN: Scroll a page region by a viewport fraction. Used by `nav -scroll` and
 *     `snapshot -scan`. Runs in the content script. Prefers an inner overflow
 *     scroller over `window` so chat logs move.
 * JA: ビューポート割合でページ領域をスクロールする。`nav -scroll` と
 *     `snapshot -scan` が使う。常駐 CS で実行する。会話欄などの内側スクローラを
 *     `window` より優先する。
 */

export type PageScrollDirection = "up" | "down"

export type PageScrollResult = {
  ok: boolean
  reason?: string
  position: number
  max: number
  atEdge: boolean
  moved: boolean
  target: string
}

const EDGE_SLACK_PX = 2

function isElement(value: EventTarget | null): value is HTMLElement {
  return value instanceof HTMLElement
}

function overflowY(element: HTMLElement): string {
  return getComputedStyle(element).overflowY
}

function canScrollY(element: HTMLElement): boolean {
  const overflow = overflowY(element)
  if (overflow !== "auto" && overflow !== "scroll" && overflow !== "overlay") {
    return false
  }
  return element.scrollHeight - element.clientHeight > EDGE_SLACK_PX
}

function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect()
  if (rect.width < 8 || rect.height < 8) {
    return false
  }
  const style = getComputedStyle(element)
  return style.display !== "none" && style.visibility !== "hidden"
}

function scrollableFrom(start: Element | null): HTMLElement | null {
  let node: Element | null = start
  while (node) {
    if (isElement(node) && canScrollY(node) && isVisible(node)) {
      return node
    }
    node = node.parentElement
  }
  return null
}

function documentScroller(): HTMLElement {
  const root = document.scrollingElement
  if (root instanceof HTMLElement) {
    return root
  }
  return document.documentElement
}

function primaryScroller(): HTMLElement {
  let best: HTMLElement | null = null
  let bestRange = 0
  const nodes = document.body ? Array.from(document.body.querySelectorAll("*")) : []
  for (const node of nodes) {
    if (!(node instanceof HTMLElement) || !canScrollY(node) || !isVisible(node)) {
      continue
    }
    const range = node.scrollHeight - node.clientHeight
    if (range > bestRange) {
      best = node
      bestRange = range
    }
  }
  if (best !== null) {
    return best
  }
  return documentScroller()
}

function describeTarget(element: HTMLElement): string {
  if (element.id.length > 0) {
    return `#${element.id}`
  }
  const role = element.getAttribute("role")
  if (role !== null && role.length > 0) {
    return `${element.localName}[role=${role}]`
  }
  return element.localName
}

function metrics(element: HTMLElement): { position: number; max: number } {
  const max = Math.max(0, element.scrollHeight - element.clientHeight)
  return { position: Math.max(0, Math.round(element.scrollTop)), max: Math.round(max) }
}

function atEdge(direction: PageScrollDirection, position: number, max: number): boolean {
  if (direction === "up") {
    return position <= EDGE_SLACK_PX
  }
  return position >= max - EDGE_SLACK_PX
}

function resolveTarget(selector: string): { ok: true; element: HTMLElement } | { ok: false; reason: string } {
  const trimmed = selector.trim()
  if (trimmed.length === 0) {
    return { ok: true, element: primaryScroller() }
  }
  let matched: Element | null = null
  try {
    matched = document.querySelector(trimmed)
  } catch {
    return { ok: false, reason: "bad_selector" }
  }
  if (matched === null) {
    return { ok: false, reason: "selector_missing" }
  }
  const found = scrollableFrom(matched)
  if (found !== null) {
    return { ok: true, element: found }
  }
  if (matched instanceof HTMLElement) {
    return { ok: true, element: matched }
  }
  return { ok: false, reason: "not_scrollable" }
}

export function encodeScrollDetail(result: {
  position: number
  max: number
  atEdge: boolean
  target: string
}): string {
  const target = result.target.replace(/\s+/g, "_")
  return `scroll pos=${result.position} max=${result.max} edge=${result.atEdge ? "1" : "0"} target=${target}`
}

export function bmxtPageScrollInjected(
  direction: PageScrollDirection,
  selector: string,
  stepVh: number
): PageScrollResult {
  const target = resolveTarget(selector)
  if (target.ok === false) {
    return {
      ok: false,
      reason: target.reason,
      position: 0,
      max: 0,
      atEdge: false,
      moved: false,
      target: ""
    }
  }
  const element = target.element
  const before = metrics(element)
  const fraction = Number.isFinite(stepVh) ? stepVh / 100 : 1
  const viewport = element === documentScroller() ? window.innerHeight : element.clientHeight
  const delta = Math.max(1, Math.round(viewport * fraction))
  const signed = direction === "up" ? -delta : delta
  try {
    element.scrollBy({ top: signed, left: 0, behavior: "auto" })
  } catch {
    element.scrollTop = element.scrollTop + signed
  }
  const after = metrics(element)
  return {
    ok: true,
    position: after.position,
    max: after.max,
    atEdge: atEdge(direction, after.position, after.max),
    moved: after.position !== before.position,
    target: describeTarget(element)
  }
}
