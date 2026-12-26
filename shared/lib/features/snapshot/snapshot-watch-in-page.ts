/**
 * EN: In-page measurement and text extract for snapshot watch.
 *     Imported by the content script. Keep DOM reads local to the page.
 * JA: snapshot watch のページ内計測とテキスト抽出。CS から import する。
 */

import {
  joinSnapshotWatchTextRuns,
  snapshotWatchMountedCaptureText,
  type SnapshotWatchTextRun
} from "./snapshot-watch-capture.ts"
import {
  snapshotWatchRectInVisibleRange,
  type SnapshotWatchRect
} from "./snapshot-watch-viewport.ts"

export type SnapshotWatchPageFacts = {
  probeOk: boolean
  fullText: string
  viewportText: string
  fullTextBytes: number
  viewportTextBytes: number
  scrollHeight: number
  clientHeight: number
  innerScroller: boolean
  virtualizedHint: boolean
  fullContainsViewport: boolean
  title: string
  url: string
  scrollTop: number
  scrollerKind: "window" | "element"
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length
}

function clipUtf8(text: string, maxBytes: number): string {
  if (utf8Bytes(text) <= maxBytes) {
    return text
  }
  let bytes = 0
  let index = 0
  while (index < text.length) {
    const code = text.charCodeAt(index)
    let unitBytes = 3
    let units = 1
    if (code < 0x80) {
      unitBytes = 1
    } else if (code < 0x800) {
      unitBytes = 2
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        unitBytes = 4
        units = 2
      }
    }
    if (bytes + unitBytes > maxBytes) {
      break
    }
    bytes += unitBytes
    index += units
  }
  return text.slice(0, index)
}

function isOverflowScroller(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el)
  const overflowY = style.overflowY
  if (overflowY !== "auto" && overflowY !== "scroll" && overflowY !== "overlay") {
    return false
  }
  return el.scrollHeight > el.clientHeight + 8
}

function findPrimaryScroller(): { kind: "window" | "element"; element: HTMLElement | null } {
  const doc = document.scrollingElement
  const windowHeight = doc instanceof HTMLElement ? doc.scrollHeight : document.documentElement.scrollHeight
  const windowClient = window.innerHeight
  let best: HTMLElement | null = null
  let bestArea = 0
  const nodes = document.querySelectorAll("body *")
  const limit = Math.min(nodes.length, 4000)
  for (let i = 0; i < limit; i += 1) {
    const node = nodes[i]
    if (!(node instanceof HTMLElement)) {
      continue
    }
    if (!isOverflowScroller(node)) {
      continue
    }
    const rect = node.getBoundingClientRect()
    const visibleW = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0)
    const visibleH = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0)
    if (visibleW <= 0 || visibleH <= 0) {
      continue
    }
    const area = visibleW * visibleH
    if (area > bestArea) {
      bestArea = area
      best = node
    }
  }
  if (best && bestArea > window.innerWidth * windowClient * 0.35) {
    return { kind: "element", element: best }
  }
  if (windowHeight > windowClient + 8) {
    return { kind: "window", element: null }
  }
  if (best) {
    return { kind: "element", element: best }
  }
  return { kind: "window", element: null }
}

function virtualizedHintFor(scroller: HTMLElement | null): boolean {
  const root = scroller ?? document.body
  if (!root) {
    return false
  }
  const children = root.children
  if (children.length < 4) {
    return false
  }
  let recycled = 0
  const sample = Math.min(children.length, 40)
  for (let i = 0; i < sample; i += 1) {
    const child = children[i]
    if (!(child instanceof HTMLElement)) {
      continue
    }
    const style = window.getComputedStyle(child)
    if (style.position === "absolute" || (style.transform !== "" && style.transform !== "none")) {
      recycled += 1
    }
  }
  if (recycled >= Math.max(3, Math.floor(sample * 0.5))) {
    return true
  }
  const scrollHeight = scroller ? scroller.scrollHeight : document.documentElement.scrollHeight
  const clientHeight = scroller ? scroller.clientHeight : window.innerHeight
  return scrollHeight > clientHeight * 3 && children.length > 0 && children.length < 24
}

function rectOf(el: Element): SnapshotWatchRect {
  const rect = el.getBoundingClientRect()
  return {
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
    width: rect.width,
    height: rect.height
  }
}

function elementVisibleInWatchRange(el: Element, scroller: HTMLElement | null): boolean {
  const scrollerRect = scroller ? rectOf(scroller) : null
  return snapshotWatchRectInVisibleRange(rectOf(el), window.innerWidth, window.innerHeight, scrollerRect)
}

function collectVisibleText(maxBytes: number, scroller: HTMLElement | null): string {
  const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT)
  const lines: string[] = []
  let current = ""
  let node = walker.nextNode()
  while (node) {
    const parent = node.parentElement
    if (parent && elementVisibleInWatchRange(parent, scroller)) {
      const value = node.textContent ?? ""
      if (value.trim().length > 0) {
        current += value
      }
    } else if (current.trim().length > 0) {
      lines.push(current.replace(/\s+/g, " ").trim())
      current = ""
    }
    node = walker.nextNode()
  }
  if (current.trim().length > 0) {
    lines.push(current.replace(/\s+/g, " ").trim())
  }
  return clipUtf8(lines.join("\n"), maxBytes)
}

function collectMountedTextRuns(root: HTMLElement, scrollTop: number): SnapshotWatchTextRun[] {
  const runs: SnapshotWatchTextRun[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let index = 0
  let node = walker.nextNode()
  while (node) {
    const parent = node.parentElement
    const value = (node.textContent ?? "").replace(/\s+/g, " ").trim()
    if (parent && value.length > 0) {
      const rect = parent.getBoundingClientRect()
      runs.push({
        top: rect.top + scrollTop,
        left: rect.left,
        index,
        text: value
      })
    }
    index += 1
    node = walker.nextNode()
  }
  return runs
}

function fullTextOf(scroller: HTMLElement | null, maxBytes: number): string {
  const root = scroller ?? document.body
  if (!root) {
    return ""
  }
  const scrollTop = scroller ? scroller.scrollTop : window.scrollY
  const ordered = joinSnapshotWatchTextRuns(collectMountedTextRuns(root, scrollTop))
  if (ordered.trim().length > 0) {
    return clipUtf8(ordered, maxBytes)
  }
  if (scroller) {
    return clipUtf8(scroller.innerText ?? "", maxBytes)
  }
  return clipUtf8(document.body?.innerText ?? "", maxBytes)
}

function viewportCoveredByFull(fullText: string, viewportText: string): boolean {
  const hay = fullText.replace(/\s+/g, " ").trim()
  const lines = viewportText
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 8)
  if (lines.length === 0) {
    return hay.length > 0
  }
  let hit = 0
  for (const line of lines) {
    if (hay.includes(line)) {
      hit += 1
    }
  }
  return hit * 2 >= lines.length
}

export function bmxtSnapshotWatchProbeInPage(maxBytes: number): SnapshotWatchPageFacts {
  try {
    const scroller = findPrimaryScroller()
    const fullText = fullTextOf(scroller.element, maxBytes)
    const viewportText = collectVisibleText(maxBytes, scroller.element)
    const scrollHeight = scroller.element
      ? scroller.element.scrollHeight
      : document.documentElement.scrollHeight
    const clientHeight = scroller.element ? scroller.element.clientHeight : window.innerHeight
    const scrollTop = scroller.element ? scroller.element.scrollTop : window.scrollY
    return {
      probeOk: true,
      fullText,
      viewportText,
      fullTextBytes: utf8Bytes(fullText),
      viewportTextBytes: utf8Bytes(viewportText),
      scrollHeight,
      clientHeight,
      innerScroller: scroller.kind === "element",
      virtualizedHint: virtualizedHintFor(scroller.element),
      fullContainsViewport: viewportCoveredByFull(fullText, viewportText),
      title: document.title ?? "",
      url: location.href,
      scrollTop,
      scrollerKind: scroller.kind
    }
  } catch {
    return {
      probeOk: false,
      fullText: "",
      viewportText: "",
      fullTextBytes: 0,
      viewportTextBytes: 0,
      scrollHeight: 0,
      clientHeight: 0,
      innerScroller: false,
      virtualizedHint: false,
      fullContainsViewport: false,
      title: "",
      url: "",
      scrollTop: 0,
      scrollerKind: "window"
    }
  }
}

export function bmxtSnapshotWatchExtractInPage(
  mode: "full-document" | "viewport-stitch",
  maxBytes: number
): { text: string; facts: SnapshotWatchPageFacts } {
  const facts = bmxtSnapshotWatchProbeInPage(maxBytes)
  void mode
  return { text: snapshotWatchMountedCaptureText(facts), facts }
}
