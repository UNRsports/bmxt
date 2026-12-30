import type { SnapshotRuleSelection } from "./snapshot-rule-types.ts"

export type SnapshotRuleExtract = { found: boolean; text: string }

function queryAll(selector: string): Element[] {
  try {
    return Array.from(document.querySelectorAll(selector))
  } catch {
    return []
  }
}

function elementText(element: Element): string {
  if (element instanceof HTMLElement) {
    return element.innerText
  }
  return ""
}

function isRendered(element: Element): boolean {
  const style = getComputedStyle(element)
  if (style.display === "none") {
    return false
  }
  return true
}

function isBlock(element: Element): boolean {
  const display = getComputedStyle(element).display
  return !display.startsWith("inline") && display !== "contents"
}

/** EN: innerText of `root` without the excluded descendants. The page DOM is left as is. */
function textWithout(root: Element, excluded: ReadonlySet<Element>, holders: ReadonlySet<Element>): string {
  if (excluded.has(root)) {
    return ""
  }
  if (!holders.has(root)) {
    return elementText(root)
  }
  let out = ""
  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const value = (child.textContent ?? "").replace(/\s+/g, " ")
      if (value.trim().length > 0) {
        out += value
      }
      continue
    }
    if (!(child instanceof Element) || excluded.has(child) || !isRendered(child)) {
      continue
    }
    if (child.tagName === "BR") {
      out += "\n"
      continue
    }
    const text = textWithout(child, excluded, holders)
    if (text.length === 0) {
      continue
    }
    if (isBlock(child)) {
      if (out.length > 0 && !out.endsWith("\n")) {
        out += "\n"
      }
      out += text
      if (!out.endsWith("\n")) {
        out += "\n"
      }
    } else {
      out += text
    }
  }
  return out
}

export function snapshotRuleIncludedElements(selection: SnapshotRuleSelection): Element[] {
  const matched = new Set<Element>()
  for (const selector of selection.include) {
    for (const element of queryAll(selector)) {
      matched.add(element)
    }
  }
  const outer = Array.from(matched).filter((element) => {
    let parent = element.parentElement
    while (parent) {
      if (matched.has(parent)) {
        return false
      }
      parent = parent.parentElement
    }
    return true
  })
  outer.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  return outer
}

export function extractSnapshotRuleText(selection: SnapshotRuleSelection): SnapshotRuleExtract {
  const roots = snapshotRuleIncludedElements(selection)
  if (roots.length === 0) {
    return { found: false, text: "" }
  }
  const excluded = new Set<Element>()
  for (const selector of selection.exclude) {
    for (const element of queryAll(selector)) {
      excluded.add(element)
    }
  }
  const holders = new Set<Element>()
  for (const element of excluded) {
    let parent = element.parentElement
    while (parent && !holders.has(parent)) {
      holders.add(parent)
      parent = parent.parentElement
    }
  }
  const parts: string[] = []
  for (const root of roots) {
    const text = textWithout(root, excluded, holders).trim()
    if (text.length > 0) {
      parts.push(text)
    }
  }
  return { found: true, text: parts.join("\n\n") }
}
