/**
 * EN: Discrete nav path actions (click / move / type) inside the content-script bundle.
 * JA: 離散 nav path 操作（click / move / type）。常駐 CS バンドル内で実行。
 */

import { resolveNodeFromPath } from "./injected-dom-path.ts"

export type DomNavPathAction = "click" | "move" | "type"

export type DomNavPathResult = { ok: boolean; reason?: string }

function scrollTargetIntoView(target: Element): void {
  const scrollIntoView = (target as HTMLElement).scrollIntoView
  if (typeof scrollIntoView !== "function") {
    return
  }
  try {
    scrollIntoView.call(target, { block: "center", inline: "nearest", behavior: "smooth" })
  } catch {
    scrollIntoView.call(target)
  }
}

function isVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement
  const style = globalThis.getComputedStyle?.(htmlEl)
  if (style) {
    if (style.visibility === "hidden" || style.display === "none") {
      return false
    }
  }
  const rect = htmlEl.getBoundingClientRect?.()
  if (!rect) {
    return true
  }
  return rect.width > 0 && rect.height > 0
}

function clickElement(el: Element): void {
  const htmlEl = el as HTMLElement
  const rect = htmlEl.getBoundingClientRect()
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  if (typeof MouseEvent === "function") {
    const opts: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      view: globalThis.window ?? undefined,
      clientX: cx,
      clientY: cy,
      button: 0
    }
    htmlEl.dispatchEvent(new MouseEvent("pointerdown", opts))
    htmlEl.dispatchEvent(new MouseEvent("mousedown", opts))
    htmlEl.dispatchEvent(new MouseEvent("pointerup", opts))
    htmlEl.dispatchEvent(new MouseEvent("mouseup", opts))
    htmlEl.dispatchEvent(new MouseEvent("click", opts))
  }
  if (typeof htmlEl.click === "function") {
    htmlEl.click()
  }
}

function typeIntoElement(el: Element, text: string): DomNavPathResult {
  const htmlEl = el as HTMLElement
  if (typeof htmlEl.focus === "function") {
    htmlEl.focus()
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.value = text
    el.dispatchEvent(new Event("input", { bubbles: true }))
    el.dispatchEvent(new Event("change", { bubbles: true }))
    return { ok: true }
  }
  if (htmlEl.isContentEditable) {
    htmlEl.textContent = text
    htmlEl.dispatchEvent(new Event("input", { bubbles: true }))
    return { ok: true }
  }
  return { ok: false, reason: "not_editable" }
}

/**
 * EN: Resolve path → element, then click / scroll-to / type. Coords stay in-page only.
 * JA: path → 要素解決のうえ click／移動／入力。座標はページ内のみ。
 */
export function bmxtDomNavPathInjected(
  action: DomNavPathAction,
  path: number[],
  text = ""
): DomNavPathResult {
  const el = resolveNodeFromPath(path)
  if (!el) {
    return { ok: false, reason: "missing" }
  }
  if (!isVisible(el)) {
    return { ok: false, reason: "not_visible" }
  }
  scrollTargetIntoView(el)
  if (action === "move") {
    return { ok: true }
  }
  if (action === "click") {
    clickElement(el)
    return { ok: true }
  }
  if (action === "type") {
    if (text.trim().length === 0) {
      return { ok: false, reason: "empty_text" }
    }
    return typeIntoElement(el, text)
  }
  return { ok: false, reason: "unknown_action" }
}
