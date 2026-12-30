import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { SNAPSHOT_RULE_SELECTOR_MAX_BYTES } from "./snapshot-spec.gen.ts"

const SEMANTIC_TAGS = new Set([
  "main",
  "article",
  "section",
  "aside",
  "nav",
  "header",
  "footer",
  "form",
  "table",
  "dialog",
  "pre",
  "blockquote"
])

const MAX_ATTRIBUTE_CHARS = 80

/** EN: True for ids and class names that look machine generated. */
export function isGeneratedCssName(name: string): boolean {
  if (name.length === 0 || name.length > 40) {
    return true
  }
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) {
    return true
  }
  if (/\d{3,}/.test(name) || /[0-9a-f]{8,}/i.test(name)) {
    return true
  }
  if (/^(css|sc|jsx|emotion|svelte|ng)-/i.test(name)) {
    return true
  }
  // Mixed letters and digits in one short chunk, e.g. `x1a2b3` or `Button_a1b2`.
  for (const chunk of name.split(/[-_]/)) {
    if (chunk.length >= 4 && /\d/.test(chunk) && /[a-z]/i.test(chunk) && /[a-z]\d+[a-z]|\d[a-z]/i.test(chunk)) {
      return true
    }
  }
  return false
}

function attributeValue(element: Element, name: string): string | null {
  const value = element.getAttribute(name)
  if (value === null) {
    return null
  }
  if (value.trim().length === 0 || value.length > MAX_ATTRIBUTE_CHARS) {
    return null
  }
  // Quotes and braces would complicate the command line; skip such values.
  if (/['"\\{}<>|;&`$]/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    return null
  }
  return value
}

function attributeSelector(name: string, value: string): string {
  return `[${name}="${value}"]`
}

function tagOf(element: Element): string {
  return CSS.escape(element.localName)
}

function stableClasses(element: Element): string[] {
  return Array.from(element.classList)
    .filter((name) => !isGeneratedCssName(name))
    .slice(0, 2)
}

function countMatches(selector: string): number {
  try {
    return document.querySelectorAll(selector).length
  } catch {
    return 0
  }
}

function isUnique(selector: string, element: Element): boolean {
  try {
    const found = document.querySelectorAll(selector)
    return found.length === 1 && found[0] === element
  } catch {
    return false
  }
}

/** EN: Selectors that describe this element on its own, most stable first. */
function ownCandidates(element: Element): string[] {
  const tag = tagOf(element)
  const out: string[] = []
  const id = element.id
  if (id && !isGeneratedCssName(id)) {
    out.push(`#${CSS.escape(id)}`)
  }
  const testId = attributeValue(element, "data-testid")
  if (testId) {
    out.push(attributeSelector("data-testid", testId))
  }
  const role = attributeValue(element, "role")
  const label = attributeValue(element, "aria-label")
  if (role) {
    out.push(attributeSelector("role", role))
    out.push(`${tag}${attributeSelector("role", role)}`)
  }
  if (label) {
    out.push(`${tag}${attributeSelector("aria-label", label)}`)
    if (role) {
      out.push(`${attributeSelector("role", role)}${attributeSelector("aria-label", label)}`)
    }
  }
  if (SEMANTIC_TAGS.has(element.localName) || element.localName.includes("-")) {
    out.push(tag)
  }
  const classes = stableClasses(element)
  if (classes.length > 0) {
    out.push(`${tag}.${CSS.escape(classes[0]!)}`)
  }
  if (classes.length > 1) {
    out.push(`${tag}.${CSS.escape(classes[0]!)}.${CSS.escape(classes[1]!)}`)
  }
  return out
}

function stepOf(element: Element): string {
  const candidates = ownCandidates(element)
  const base = candidates[0] ?? tagOf(element)
  const parent = element.parentElement
  if (!parent) {
    return base
  }
  const siblings = Array.from(parent.children)
  const sameBase = siblings.filter((sibling) => sibling.matches(base))
  if (sameBase.length <= 1) {
    return base
  }
  const sameTag = siblings.filter((sibling) => sibling.localName === element.localName)
  return `${tagOf(element)}:nth-of-type(${sameTag.indexOf(element) + 1})`
}

/** EN: A CSS selector that matches only `element` on the current page. */
export function buildSnapshotRuleSelector(element: Element): string | null {
  for (const candidate of ownCandidates(element)) {
    if (isUnique(candidate, element)) {
      return candidate
    }
  }
  const own = ownCandidates(element)[0] ?? tagOf(element)
  let ancestor = element.parentElement
  while (ancestor && ancestor !== document.body) {
    for (const prefix of ownCandidates(ancestor)) {
      const scoped = `${prefix} ${own}`
      if (!exceedsUtf8Bytes(scoped, SNAPSHOT_RULE_SELECTOR_MAX_BYTES) && isUnique(scoped, element)) {
        return scoped
      }
    }
    ancestor = ancestor.parentElement
  }
  const steps: string[] = []
  let current: Element | null = element
  while (current && current !== document.documentElement) {
    steps.unshift(stepOf(current))
    const selector = steps.join(" > ")
    if (exceedsUtf8Bytes(selector, SNAPSHOT_RULE_SELECTOR_MAX_BYTES)) {
      return null
    }
    if (isUnique(selector, element)) {
      return selector
    }
    current = current.parentElement
  }
  const fallback = steps.join(" > ")
  return countMatches(fallback) > 0 ? fallback : null
}

/** EN: A stable selector shared by several elements of the same kind, or null. */
export function buildSnapshotRuleGroupSelector(element: Element): string | null {
  for (const candidate of ownCandidates(element)) {
    if (exceedsUtf8Bytes(candidate, SNAPSHOT_RULE_SELECTOR_MAX_BYTES)) {
      continue
    }
    if (countMatches(candidate) > 1) {
      return candidate
    }
  }
  return null
}
