/**
 * EN: Page-side element picker for snapshot rules.
 *     Highlighting, hover, wheel and key handling stay here because they are
 *     GUI behavior on the live page. Saving is left to the prompt shell, which
 *     builds a `snapshot -rule-set` command line from the result.
 * JA: snapshot ルールのページ上の要素選択 UI。
 *     強調 · ホバー · ホイール · キー操作はページ上の GUI の事情としてここに置く。
 *     保存はシェルが `snapshot -rule-set` の行を組み立てて行う。
 */

import { extractSnapshotRuleText } from "./snapshot-rule-extract.ts"
import {
  SNAPSHOT_RULE_PICKER_PORT,
  isSnapshotRulePickerStart,
  type SnapshotRulePickerLabelKey,
  type SnapshotRulePickerResult,
  type SnapshotRulePickerStart
} from "./snapshot-rule-picker-message.ts"
import { buildSnapshotRuleSelector } from "./snapshot-rule-selector.ts"
import { isSnapshotRuleScope } from "./snapshot-rule-types.ts"
import { SNAPSHOT_RULE_MAX_SELECTORS, type SnapshotRuleScope } from "./snapshot-spec.gen.ts"

type Mode = "include" | "exclude"

const INCLUDE_COLOR = "#2f81f7"
const EXCLUDE_COLOR = "#e5534b"
const PREVIEW_MAX_CHARS = 2000
const WHEEL_STEP_MS = 120

const SCOPE_LABELS: Record<SnapshotRuleScope, SnapshotRulePickerLabelKey> = {
  exact: "scopeExact",
  path: "scopePath",
  host: "scopeHost",
  domain: "scopeDomain"
}

let activeClose: (() => void) | null = null

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.style.cssText = css
  if (text !== undefined) {
    node.textContent = text
  }
  return node
}

const BUTTON_CSS =
  "font:inherit;color:#fff;background:#30363d;border:1px solid #57606a;border-radius:4px;padding:3px 8px;cursor:pointer;"

function button(text: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", BUTTON_CSS, text)
  node.type = "button"
  node.addEventListener("click", onClick)
  return node
}

function openPicker(start: SnapshotRulePickerStart, finish: (result: SnapshotRulePickerResult) => void): () => void {
  const { labels } = start
  const selected: Record<Mode, string[]> = { include: [], exclude: [] }
  let mode: Mode = "include"
  let scope: SnapshotRuleScope = start.defaultScope
  let hovered: Element | null = null
  let descend: Element[] = []
  let lastWheel = 0
  let closed = false

  const host = document.createElement("bmxt-snapshot-rule-picker")
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;"
  const root = host.attachShadow({ mode: "closed" })

  const marks = el("div", "position:fixed;inset:0;pointer-events:none;")
  const box = el("div", "position:fixed;display:none;pointer-events:none;box-sizing:border-box;")
  const tag = el("div", "position:absolute;left:0;top:-20px;font:11px/16px monospace;color:#fff;padding:1px 4px;white-space:nowrap;")
  box.append(tag)

  const panel = el(
    "div",
    "position:fixed;right:12px;bottom:12px;width:360px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);display:flex;flex-direction:column;box-sizing:border-box;pointer-events:auto;background:#161b22;color:#e6edf3;font:12px/1.5 system-ui,sans-serif;border:1px solid #57606a;border-radius:8px;padding:10px;box-shadow:0 6px 24px rgba(0,0,0,.4);"
  )
  const title = el("div", "font-weight:600;font-size:13px;", labels.title)
  const hint = el("div", "color:#9da7b3;margin:2px 0 8px;", labels.hint)
  const modes = el("div", "display:flex;gap:6px;margin-bottom:6px;")
  const includeButton = button(labels.include, () => setMode("include"))
  const excludeButton = button(labels.exclude, () => setMode("exclude"))
  modes.append(includeButton, excludeButton)
  const status = el("div", "color:#f0b72f;min-height:0;")
  const lists = el("div", "")
  const previewTitle = el("div", "font-weight:600;margin-top:6px;", labels.preview)
  const preview = el(
    "pre",
    "margin:2px 0 6px;max-height:100px;overflow:auto;white-space:pre-wrap;word-break:break-word;background:#0d1117;padding:6px;border-radius:4px;font:11px/1.4 monospace;"
  )
  const scopeTitle = el("div", "font-weight:600;", labels.scope)
  const scopeSelect = el("select", "width:100%;font:inherit;color:#fff;background:#30363d;border:1px solid #57606a;border-radius:4px;padding:3px;margin:2px 0 8px;")
  for (const choice of start.scopes) {
    const option = el("option", "", `${labels[SCOPE_LABELS[choice.scope]]}: ${choice.url}`)
    option.value = choice.scope
    option.selected = choice.scope === scope
    scopeSelect.append(option)
  }
  scopeSelect.addEventListener("change", () => {
    if (isSnapshotRuleScope(scopeSelect.value)) {
      scope = scopeSelect.value
    }
  })
  const actions = el("div", "display:flex;gap:6px;justify-content:flex-end;flex:none;")
  const cancelButton = button(labels.cancel, () => done({ op: "cancel" }))
  const saveButton = button(labels.save, () => {
    if (selected.include.length === 0) {
      return
    }
    done({ op: "save", scope, include: [...selected.include], exclude: [...selected.exclude] })
  })
  actions.append(cancelButton, saveButton)
  const content = el("div", "overflow:auto;min-height:0;")
  content.append(title, hint, modes, status, lists, previewTitle, preview, scopeTitle, scopeSelect)
  panel.append(content, actions)
  root.append(marks, box, panel)
  document.documentElement.append(host)

  function place(node: HTMLElement, element: Element, color: string, fill: boolean): void {
    const rect = element.getBoundingClientRect()
    node.style.display = "block"
    node.style.left = `${rect.left}px`
    node.style.top = `${rect.top}px`
    node.style.width = `${rect.width}px`
    node.style.height = `${rect.height}px`
    node.style.border = `2px ${fill ? "solid" : "dashed"} ${color}`
    node.style.background = fill ? `${color}22` : "transparent"
  }

  function drawMarks(): void {
    marks.replaceChildren()
    for (const kind of ["include", "exclude"] as const) {
      for (const selector of selected[kind]) {
        for (const element of Array.from(document.querySelectorAll(selector)).slice(0, 20)) {
          const mark = el("div", "position:fixed;box-sizing:border-box;pointer-events:none;")
          place(mark, element, kind === "include" ? INCLUDE_COLOR : EXCLUDE_COLOR, false)
          marks.append(mark)
        }
      }
    }
  }

  function drawHover(): void {
    if (!hovered || !hovered.isConnected) {
      box.style.display = "none"
      return
    }
    const color = mode === "include" ? INCLUDE_COLOR : EXCLUDE_COLOR
    place(box, hovered, color, true)
    tag.style.background = color
    tag.textContent = hovered.id ? `${hovered.localName}#${hovered.id.slice(0, 40)}` : hovered.localName
  }

  function renderList(kind: Mode, heading: string): void {
    if (selected[kind].length === 0) {
      return
    }
    lists.append(el("div", "font-weight:600;margin-top:4px;", heading))
    for (const selector of selected[kind]) {
      const row = el("div", "display:flex;gap:6px;align-items:center;margin-top:2px;")
      const code = el("code", "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:11px monospace;", selector)
      code.title = selector
      row.append(
        code,
        button(labels.remove, () => {
          selected[kind] = selected[kind].filter((item) => item !== selector)
          render()
        })
      )
      lists.append(row)
    }
  }

  function render(): void {
    includeButton.style.background = mode === "include" ? INCLUDE_COLOR : "#30363d"
    excludeButton.style.background = mode === "exclude" ? EXCLUDE_COLOR : "#30363d"
    lists.replaceChildren()
    renderList("include", labels.includeList)
    renderList("exclude", labels.excludeList)
    const text =
      selected.include.length > 0
        ? extractSnapshotRuleText({ include: selected.include, exclude: selected.exclude }).text
        : ""
    preview.textContent = text.length > 0 ? text.slice(0, PREVIEW_MAX_CHARS) : labels.previewEmpty
    saveButton.disabled = selected.include.length === 0
    saveButton.style.opacity = saveButton.disabled ? "0.5" : "1"
    saveButton.style.background = INCLUDE_COLOR
    drawMarks()
    drawHover()
  }

  function setMode(next: Mode): void {
    mode = next
    status.textContent = ""
    render()
  }

  function pick(): void {
    if (!hovered || !hovered.isConnected) {
      return
    }
    const selector = buildSnapshotRuleSelector(hovered)
    if (!selector) {
      status.textContent = labels.noSelector
      return
    }
    const list = selected[mode]
    if (list.includes(selector)) {
      selected[mode] = list.filter((item) => item !== selector)
    } else if (list.length >= SNAPSHOT_RULE_MAX_SELECTORS) {
      status.textContent = labels.limit
      return
    } else {
      list.push(selector)
    }
    status.textContent = ""
    render()
  }

  function moveUp(): void {
    const parent = hovered?.parentElement
    if (!hovered || !parent || parent === document.documentElement) {
      return
    }
    descend.push(hovered)
    hovered = parent
    drawHover()
  }

  function moveDown(): void {
    if (!hovered) {
      return
    }
    const next = descend.pop() ?? hovered.firstElementChild
    if (!next || !next.isConnected) {
      return
    }
    hovered = next
    drawHover()
  }

  function inPanel(event: Event): boolean {
    return event.composedPath().includes(host)
  }

  function swallow(event: Event): void {
    if (inPanel(event)) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  function onMove(event: MouseEvent): void {
    if (inPanel(event)) {
      return
    }
    const target = document.elementFromPoint(event.clientX, event.clientY)
    if (!target || target === host || target === document.documentElement) {
      return
    }
    if (target === hovered || descend[0] === target) {
      return
    }
    hovered = target
    descend = []
    drawHover()
  }

  function onClick(event: MouseEvent): void {
    if (inPanel(event)) {
      return
    }
    swallow(event)
    pick()
  }

  function onWheel(event: WheelEvent): void {
    if (inPanel(event) || event.shiftKey) {
      return
    }
    swallow(event)
    const now = Date.now()
    if (now - lastWheel < WHEEL_STEP_MS || event.deltaY === 0) {
      return
    }
    lastWheel = now
    if (event.deltaY < 0) {
      moveUp()
    } else {
      moveDown()
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      saveButton.click()
      return
    }
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopImmediatePropagation()
      done({ op: "cancel" })
      return
    }
    if (inPanel(event)) {
      return
    }
    const actionsByKey: Record<string, () => void> = {
      ArrowUp: moveUp,
      ArrowLeft: moveUp,
      ArrowDown: moveDown,
      ArrowRight: moveDown,
      Enter: pick,
      x: () => setMode(mode === "include" ? "exclude" : "include")
    }
    const action = Object.hasOwn(actionsByKey, event.key) ? actionsByKey[event.key] : undefined
    if (action) {
      event.preventDefault()
      event.stopImmediatePropagation()
      action()
    }
  }

  function onScroll(): void {
    drawMarks()
    drawHover()
  }

  const swallowed = ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "auxclick", "contextmenu"]
  for (const name of swallowed) {
    window.addEventListener(name, swallow, true)
  }
  window.addEventListener("mousemove", onMove, true)
  window.addEventListener("click", onClick, true)
  window.addEventListener("wheel", onWheel, { capture: true, passive: false })
  window.addEventListener("keydown", onKey, true)
  window.addEventListener("scroll", onScroll, true)
  window.addEventListener("resize", onScroll)

  function close(): void {
    if (closed) {
      return
    }
    closed = true
    for (const name of swallowed) {
      window.removeEventListener(name, swallow, true)
    }
    window.removeEventListener("mousemove", onMove, true)
    window.removeEventListener("click", onClick, true)
    window.removeEventListener("wheel", onWheel, true)
    window.removeEventListener("keydown", onKey, true)
    window.removeEventListener("scroll", onScroll, true)
    window.removeEventListener("resize", onScroll)
    host.remove()
    if (activeClose === close) {
      activeClose = null
    }
  }

  function done(result: SnapshotRulePickerResult): void {
    close()
    finish(result)
  }

  render()
  return close
}

export function closeSnapshotRulePickerContent(): void {
  activeClose?.()
}

export function handleSnapshotRulePickerConnect(port: chrome.runtime.Port): void {
  if (port.name !== SNAPSHOT_RULE_PICKER_PORT) {
    return
  }
  const senderId = port.sender?.id
  if (typeof senderId === "string" && senderId.length > 0 && senderId !== chrome.runtime.id) {
    port.disconnect()
    return
  }
  let close: (() => void) | null = null
  port.onMessage.addListener((raw: unknown) => {
    if (close || !isSnapshotRulePickerStart(raw)) {
      port.disconnect()
      return
    }
    closeSnapshotRulePickerContent()
    close = openPicker(raw, (result) => {
      try {
        port.postMessage(result)
      } catch {
        /* the shell is gone */
      }
    })
    activeClose = close
  })
  port.onDisconnect.addListener(() => {
    close?.()
  })
}
