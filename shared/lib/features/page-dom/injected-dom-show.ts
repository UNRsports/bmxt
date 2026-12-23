/**
 * EN: Injected into the target tab via `chrome.scripting.executeScript` — no imports, no outer scope.
 *     All helpers must be nested inside `bmxtDomShowInjected` (Chrome serializes only this function).
 * JA: 対象タブに注入。外部依存・クロージャ禁止。
 *     ヘルパーはすべて `bmxtDomShowInjected` 内に置く（Chrome はこの関数だけをシリアライズする）。
 */

export type DomShowMode = "html" | "react"

type DomTreeEntryPayload = { line: string; path: number[] }

type ShowPayload = { kind: string; body: string; entries?: DomTreeEntryPayload[] }

/**
 * EN: `-html`: compact open-tag tree (not full outerHTML — that is O(n²) and times out on wire).
 *     `-react`: tag#id.class tree. Nested helpers only — required for executeScript.
 * JA: `-html` は開始タグ要約（outerHTML 全文は O(n²) で wire タイムアウト）。
 *     ヘルパーはネスト必須（executeScript）。
 */
export function bmxtDomShowInjected(mode: DomShowMode): ShowPayload {
  /** EN: Max UTF-8 bytes for one `--html` open-tag line (including the trailing "…"). */
  const HTML_OPEN_TAG_MAX_BYTES = 540
  /** EN: UTF-8 size of "…". */
  const ELLIPSIS_BYTES = 3
  const entries: DomTreeEntryPayload[] = []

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

  /**
   * EN: Opening-tag summary. Hierarchy comes from the walk; full outerHTML per node
   *     duplicates descendants and blows DataChannel `dom_list`.
   * JA: 開始タグ要約。階層は walk。outerHTML 全文は子孫を重複し DataChannel を壊す。
   */
  function formatHtmlOpenTagLine(el: Element, depth: number): string {
    const indent = "  ".repeat(depth)
    const tag = el.tagName.toLowerCase()
    let open = `<${tag}`
    if (el.id) {
      open += ` id="${el.id}"`
    }
    const cn = el.className
    if (typeof cn === "string" && cn.trim()) {
      const parts = cn
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4)
      if (parts.length > 0) {
        open += ` class="${parts.join(" ")}"`
      }
    }
    open += ">"
    const line = indent + open
    const clipped = clipUtf8Bytes(line, HTML_OPEN_TAG_MAX_BYTES)
    if (clipped.length === line.length) {
      return line
    }
    return `${clipUtf8Bytes(line, HTML_OPEN_TAG_MAX_BYTES - ELLIPSIS_BYTES)}…`
  }

  function formatReactLine(el: Element, depth: number): string {
    let fiber = ""
    const keys = Object.keys(el as unknown as Record<string, unknown>)
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i]
      if (k.startsWith("__reactFiber$") || k.startsWith("__reactProps$")) {
        fiber = " [react-internal]"
        break
      }
    }
    const id = el.id ? "#" + el.id : ""
    let cls = ""
    const cn = el.className
    if (typeof cn === "string" && cn) {
      const parts = cn.split(/\s+/).filter(Boolean).slice(0, 4)
      if (parts.length) {
        cls = "." + parts.join(".")
      }
    }
    const indent = "  ".repeat(depth)
    return indent + el.tagName.toLowerCase() + id + cls + fiber
  }

  function walk(node: Node, depth: number, path: number[]): void {
    if (!node || node.nodeType !== 1) {
      return
    }
    const el = node as Element
    const line =
      mode === "html" ? formatHtmlOpenTagLine(el, depth) : formatReactLine(el, depth)
    entries.push({ line, path: path.slice() })
    const kids = el.children
    for (let j = 0; j < kids.length; j += 1) {
      walk(kids[j], depth + 1, [...path, j])
    }
  }

  const bodyEl = document.body
  if (bodyEl) {
    walk(bodyEl, 0, [])
  }

  // EN: Return entries only — duplicating them into `body` doubles executeScript clone cost.
  // JA: entries のみ返す。body へ複製すると executeScript のクローンコストが倍になる。
  return {
    kind: mode === "html" ? "html" : "react",
    body: "",
    entries
  }
}
