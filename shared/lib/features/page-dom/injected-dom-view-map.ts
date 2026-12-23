/**
 * EN: In-page DOM schematic for `tab -shot` — no captureVisibleTab.
 *     Must be self-contained for `chrome.scripting.executeScript({ func })`.
 * JA: `tab -shot` 用のページ内 DOM 模式図（captureVisibleTab 不使用）。
 *     executeScript({ func }) 用に自己完結させる。
 */

export type DomViewMapTargetPayload = {
  index: number
  path: string
  kind: string
  label: string
  href: string
  x: number
  y: number
  w: number
  h: number
}

export type DomViewMapInjectedResult = {
  ok: boolean
  detail?: string
  mime?: string
  data?: string
  vw?: number
  vh?: number
  targets?: DomViewMapTargetPayload[]
}

/**
 * EN: Collect viewport interactive nodes, paint labeled boxes, return JPEG base64.
 * JA: ビューポート内操作要素を集め、ラベル付き枠を描画して JPEG base64 を返す。
 */
export function bmxtDomViewMapInjected(qualityRaw: number): DomViewMapInjectedResult {
  const DOM_PATH_SHADOW = -1
  const MAX_TARGETS = 80
  /** EN: Max UTF-8 bytes for one target label. JA: 対象ラベルの UTF-8 バイト上限。 */
  const MAX_LABEL_BYTES = 144
  /** EN: Max UTF-8 bytes painted on the canvas per label. JA: 画像に描くラベルの UTF-8 バイト上限。 */
  const MAX_PAINTED_LABEL_BYTES = 120

  // EN: Longest prefix within `maxBytes` UTF-8 bytes, cut between whole code points
  //     (local — executeScript cannot close over module scope). A lone surrogate counts as 3 bytes.
  // JA: UTF-8 で `maxBytes` バイト以内の最長の先頭を文字の境目で返す（executeScript のため関数内に置く）。
  //     対のないサロゲートは 3 バイトとして数える。
  function clipUtf8Bytes(text: string, maxBytes: number): string {
    if (text.length * 3 <= maxBytes) {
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

  function clampQuality(raw: number): number {
    if (!Number.isFinite(raw)) {
      return 60
    }
    const n = Math.trunc(raw)
    if (n < 0) {
      return 0
    }
    if (n > 100) {
      return 100
    }
    return n
  }

  function childIndex(parent: Element | ShadowRoot, child: Element): number {
    for (let i = 0; i < parent.children.length; i += 1) {
      if (parent.children[i] === child) {
        return i
      }
    }
    return -1
  }

  function parentElementChain(el: Element): Element | null {
    if (el.parentElement) {
      return el.parentElement
    }
    const parent = el.parentNode
    return parent instanceof Element ? parent : null
  }

  function buildPathForElement(el: Element): number[] | null {
    const doc = el.ownerDocument
    if (!doc.body) {
      return null
    }
    const innerPath: number[] = []
    let node: Element | null = el
    while (node && node !== doc.body) {
      const parent = parentElementChain(node)
      if (parent) {
        const idx = childIndex(parent, node)
        if (idx < 0) {
          return null
        }
        innerPath.unshift(idx)
        node = parent
        continue
      }
      const root = node.getRootNode()
      if (root instanceof ShadowRoot && root.host instanceof Element) {
        const shadowChildIdx = childIndex(root, node)
        if (shadowChildIdx < 0) {
          return null
        }
        innerPath.unshift(shadowChildIdx)
        innerPath.unshift(DOM_PATH_SHADOW)
        node = root.host
        continue
      }
      return null
    }
    if (node !== doc.body) {
      return null
    }
    return innerPath
  }

  function isVisibleInViewport(el: Element): boolean {
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) {
      return false
    }
    const vh = window.innerHeight
    const vw = window.innerWidth
    if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) {
      return false
    }
    const style = window.getComputedStyle(el)
    if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") {
      return false
    }
    return true
  }

  function classifyKind(el: Element): string | null {
    const tag = el.tagName.toLowerCase()
    const role = (el.getAttribute("role") ?? "").toLowerCase()
    const href = (el.getAttribute("href") ?? "").trim()
    const inputType =
      tag === "input" ? (el.getAttribute("type") ?? "text").toLowerCase() : null
    const ce = el.getAttribute("contenteditable")

    if (tag === "a" || role === "link" || (tag === "area" && href.length > 0)) {
      return "link"
    }
    if (href.length > 0 && tag !== "base" && tag !== "link") {
      return "link"
    }
    if (tag === "button" || role === "button" || role === "menuitem") {
      return "button"
    }
    if (
      tag === "input" &&
      (inputType === "button" || inputType === "submit" || inputType === "reset")
    ) {
      return "button"
    }
    if (
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      ce === "" ||
      ce === "true" ||
      ce === "plaintext-only" ||
      role === "textbox" ||
      role === "searchbox" ||
      role === "combobox"
    ) {
      return "form"
    }
    if (tag === "summary") {
      return "link"
    }
    return null
  }

  function shortLabel(el: Element): string {
    const aria = (el.getAttribute("aria-label") ?? "").trim()
    if (aria.length > 0) {
      return clipUtf8Bytes(aria, MAX_LABEL_BYTES)
    }
    const title = (el.getAttribute("title") ?? "").trim()
    if (title.length > 0) {
      return clipUtf8Bytes(title, MAX_LABEL_BYTES)
    }
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim()
    if (text.length > 0) {
      return clipUtf8Bytes(text, MAX_LABEL_BYTES)
    }
    const href = (el.getAttribute("href") ?? "").trim()
    if (href.length > 0) {
      return clipUtf8Bytes(href, MAX_LABEL_BYTES)
    }
    const name = (el.getAttribute("name") ?? "").trim()
    if (name.length > 0) {
      return clipUtf8Bytes(name, MAX_LABEL_BYTES)
    }
    return el.tagName.toLowerCase()
  }

  function walk(root: Element | ShadowRoot, visit: (el: Element) => void): void {
    const kids = root.children
    for (let i = 0; i < kids.length; i += 1) {
      const el = kids[i]!
      visit(el)
      if (el.shadowRoot) {
        walk(el.shadowRoot, visit)
      }
      walk(el, visit)
    }
  }

  const quality = clampQuality(qualityRaw)
  const body = document.body
  if (!body) {
    return { ok: false, detail: "no_body" }
  }

  type Hit = {
    el: Element
    kind: string
    path: number[]
    rect: DOMRect
    label: string
    href: string
  }
  const hits: Hit[] = []

  walk(body, (el) => {
    if (hits.length >= MAX_TARGETS) {
      return
    }
    const kind = classifyKind(el)
    if (kind == null || !isVisibleInViewport(el)) {
      return
    }
    const path = buildPathForElement(el)
    if (path == null) {
      return
    }
    const rect = el.getBoundingClientRect()
    hits.push({
      el,
      kind,
      path,
      rect,
      label: shortLabel(el),
      href: (el.getAttribute("href") ?? "").trim()
    })
  })

  hits.sort((a, b) => {
    if (a.rect.top !== b.rect.top) {
      return a.rect.top - b.rect.top
    }
    return a.rect.left - b.rect.left
  })

  const vw = Math.max(1, Math.floor(window.innerWidth))
  const vh = Math.max(1, Math.floor(window.innerHeight))
  const canvas = document.createElement("canvas")
  canvas.width = vw
  canvas.height = vh
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    return { ok: false, detail: "no_2d_context" }
  }

  ctx.fillStyle = "#1a1d23"
  ctx.fillRect(0, 0, vw, vh)
  ctx.fillStyle = "#8b93a7"
  ctx.font = "12px monospace"
  ctx.fillText(`BMXt DOM view map  ${vw}x${vh}  targets=${hits.length}`, 8, 16)

  const kindColor: Record<string, string> = {
    link: "#4ea1ff",
    button: "#5dce8a",
    form: "#e6b84d"
  }

  const targets: DomViewMapTargetPayload[] = []
  for (let i = 0; i < hits.length; i += 1) {
    const hit = hits[i]!
    const index = i + 1
    const x = Math.max(0, Math.floor(hit.rect.left))
    const y = Math.max(0, Math.floor(hit.rect.top))
    const w = Math.max(1, Math.floor(hit.rect.width))
    const h = Math.max(1, Math.floor(hit.rect.height))
    const color = kindColor[hit.kind] ?? "#c0c6d4"
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.strokeRect(x + 0.5, y + 0.5, Math.min(w, vw - x), Math.min(h, vh - y))
    const badge = `#${index}`
    ctx.fillStyle = color
    ctx.fillRect(x, Math.max(0, y - 14), Math.min(36, vw - x), 14)
    ctx.fillStyle = "#111"
    ctx.font = "11px monospace"
    ctx.fillText(badge, x + 2, Math.max(10, y - 3))
    ctx.fillStyle = "#e8ecf4"
    ctx.fillText(clipUtf8Bytes(hit.label, MAX_PAINTED_LABEL_BYTES), x + 2, Math.min(vh - 4, y + Math.min(h, 16)))

    targets.push({
      index,
      path: hit.path.join("."),
      kind: hit.kind,
      label: hit.label,
      href: hit.href,
      x,
      y,
      w,
      h
    })
  }

  let dataUrl: string
  try {
    dataUrl = canvas.toDataURL("image/jpeg", quality / 100)
  } catch {
    return { ok: false, detail: "canvas_tainted_or_failed" }
  }
  const prefix = "data:image/jpeg;base64,"
  if (!dataUrl.toLowerCase().startsWith(prefix)) {
    return { ok: false, detail: "non_jpeg_encode" }
  }
  const data = dataUrl.slice(prefix.length)
  if (data.length === 0) {
    return { ok: false, detail: "empty_encode" }
  }

  return {
    ok: true,
    mime: "image/jpeg",
    data,
    vw,
    vh,
    targets
  }
}
