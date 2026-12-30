import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import { parseHTML } from "linkedom"
import {
  bmxtPageScrollInjected,
  encodeScrollDetail
} from "../../../../shared/lib/features/page-dom/injected-page-scroll.ts"

type ParsedDom = ReturnType<typeof parseHTML>

const savedGlobals: Record<string, unknown> = {}

function installDom({ document, window }: ParsedDom): void {
  for (const key of [
    "document",
    "Element",
    "HTMLElement",
    "Node",
    "window"
  ] as const) {
    savedGlobals[key] = globalThis[key]
    globalThis[key] = (window as unknown as Record<string, unknown>)[key] ?? document[key]
  }
  savedGlobals.getComputedStyle = globalThis.getComputedStyle
  globalThis.document = document
  globalThis.window = window as unknown as Window & typeof globalThis
  globalThis.HTMLElement = window.HTMLElement
  globalThis.getComputedStyle = ((element: Element) => {
    const html = element as HTMLElement
    const overflowY = html.style?.overflowY || "visible"
    return {
      overflowY,
      display: html.style?.display || "block",
      visibility: html.style?.visibility || "visible"
    } as CSSStyleDeclaration
  }) as typeof getComputedStyle
}

function restoreGlobals(): void {
  for (const [key, value] of Object.entries(savedGlobals)) {
    if (value === undefined) {
      Reflect.deleteProperty(globalThis, key)
    } else {
      globalThis[key] = value
    }
  }
}

describe("injected-page-scroll", () => {
  afterEach(() => {
    restoreGlobals()
  })

  it("encodes scroll detail without spaces in the target", () => {
    assert.equal(
      encodeScrollDetail({ position: 12, max: 80, atEdge: false, target: "div role" }),
      "scroll pos=12 max=80 edge=0 target=div_role"
    )
  })

  it("scrolls the primary inner region and reports the edge", () => {
    const parsed = parseHTML(
      '<html><body><div id="log" style="overflow-y:auto"><p>old</p><p>new</p></div></body></html>'
    )
    installDom(parsed)
    const log = parsed.document.getElementById("log")
    assert.ok(log !== null)
    log.style.overflowY = "auto"
    Object.defineProperty(log, "scrollHeight", { configurable: true, value: 400 })
    Object.defineProperty(log, "clientHeight", { configurable: true, value: 100 })
    Object.defineProperty(log, "scrollTop", { configurable: true, writable: true, value: 0 })
    log.getBoundingClientRect = () =>
      ({ width: 200, height: 100, top: 0, left: 0, bottom: 100, right: 200, x: 0, y: 0, toJSON() {} }) as DOMRect
    log.scrollBy = ((options?: ScrollToOptions | number) => {
      const top = typeof options === "object" && options !== null ? Number(options.top ?? 0) : 0
      log.scrollTop = Math.min(300, Math.max(0, log.scrollTop + top))
    }) as typeof log.scrollBy
    const result = bmxtPageScrollInjected("down", "", 100)
    assert.equal(result.ok, true)
    assert.equal(result.target, "#log")
    assert.equal(result.moved, true)
    assert.ok(result.position > 0)
  })
})
