/**
 * EN: In-page list of stable CSS selectors for `snapshot -rule-candidates`.
 *     Imported by the content script. Keep DOM reads local to the page.
 * JA: `snapshot -rule-candidates` 用の安定した CSS セレクタ一覧。CS から import する。
 */

import { clipUtf8, exceedsUtf8Bytes, toWellFormedText, utf8ByteLength } from "../format/utf8-text.ts"
import { extractSnapshotRuleText } from "./snapshot-rule-extract.ts"
import { buildSnapshotRuleGroupSelector, buildSnapshotRuleSelector } from "./snapshot-rule-selector.ts"
import { SNAPSHOT_RULE_SELECTOR_MAX_BYTES, SNAPSHOT_WATCH_URL_MAX_BYTES } from "./snapshot-spec.gen.ts"
import {
  SNAPSHOT_SELECTOR_CANDIDATES_MAX,
  SNAPSHOT_SELECTOR_SAMPLE_MAX_BYTES,
  type SnapshotSelectorCandidate,
  type SnapshotSelectorCandidates
} from "./snapshot-watch-message.ts"

const MAX_VISITED = 4000
const MAX_DEPTH = 40
const MIN_TEXT_BYTES = 40
const MAX_SAME_GROUP = 2

const SKIPPED_TAGS = new Set(["script", "style", "noscript", "template", "svg", "iframe", "head", "link", "meta"])

const NOTABLE_TAGS = new Set([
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
  "ul",
  "ol",
  "h1",
  "h2",
  "h3"
])

function isNotable(element: Element): boolean {
  if (NOTABLE_TAGS.has(element.localName) || element.localName.includes("-")) {
    return true
  }
  return element.hasAttribute("role") || element.hasAttribute("data-testid") || element.id.length > 0
}

function isContainer(element: Element): boolean {
  const display = getComputedStyle(element).display
  if (display === "none" || display === "contents" || display.startsWith("inline")) {
    return false
  }
  return true
}

function textOf(element: Element): string {
  return element instanceof HTMLElement ? element.innerText.trim() : ""
}

function sampleOf(text: string): string {
  const flat = toWellFormedText(text.slice(0, 400)).replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim()
  return clipUtf8(flat, SNAPSHOT_SELECTOR_SAMPLE_MAX_BYTES)
}

function isUsableSelector(selector: string | null): selector is string {
  return (
    selector !== null &&
    selector.trim().length > 0 &&
    !exceedsUtf8Bytes(selector, SNAPSHOT_RULE_SELECTOR_MAX_BYTES) &&
    !/[\u0000-\u001f\u007f{}]/.test(selector)
  )
}

type Visit = { element: Element; depth: number; parentBytes: number }

export function bmxtSnapshotSelectorCandidatesInPage(): SnapshotSelectorCandidates {
  const url = clipUtf8(toWellFormedText(location.href), SNAPSHOT_WATCH_URL_MAX_BYTES)
  const candidates: SnapshotSelectorCandidate[] = []
  const body = document.body
  if (!body) {
    return { url, candidates }
  }
  const seen = new Set<string>()
  const groupCounts = new Map<string, number>()
  const queue: Visit[] = []
  const bodyBytes = utf8ByteLength(textOf(body))
  for (const child of Array.from(body.children)) {
    queue.push({ element: child, depth: 1, parentBytes: bodyBytes })
  }

  let visited = 0
  for (let index = 0; index < queue.length && visited < MAX_VISITED; index += 1) {
    if (candidates.length >= SNAPSHOT_SELECTOR_CANDIDATES_MAX) {
      break
    }
    const visit = queue[index]!
    const element = visit.element
    visited += 1
    if (SKIPPED_TAGS.has(element.localName) || !(element instanceof HTMLElement)) {
      continue
    }
    if (getComputedStyle(element).display === "none") {
      continue
    }
    const text = textOf(element)
    const bytes = utf8ByteLength(text)
    if (bytes === 0) {
      continue
    }

    let nextParentBytes = visit.parentBytes
    const notable = isNotable(element)
    const smaller = bytes < visit.parentBytes
    if (isContainer(element) && (notable || (smaller && bytes >= MIN_TEXT_BYTES))) {
      const group = buildSnapshotRuleGroupSelector(element)
      if (isUsableSelector(group) && !seen.has(group) && notable) {
        seen.add(group)
        const grouped = extractSnapshotRuleText({ include: [group], exclude: [] }).text
        candidates.push({ selector: group, bytes: utf8ByteLength(grouped), sample: sampleOf(grouped) })
      }
      const groupKey = group ?? ""
      const used = groupKey.length > 0 ? (groupCounts.get(groupKey) ?? 0) : 0
      if (used < MAX_SAME_GROUP && candidates.length < SNAPSHOT_SELECTOR_CANDIDATES_MAX) {
        const selector = buildSnapshotRuleSelector(element)
        if (isUsableSelector(selector) && !seen.has(selector)) {
          seen.add(selector)
          candidates.push({ selector, bytes, sample: sampleOf(text) })
          nextParentBytes = bytes
          if (groupKey.length > 0) {
            groupCounts.set(groupKey, used + 1)
          }
        }
      } else if (used >= MAX_SAME_GROUP) {
        // Later repeats of the same group add nothing new.
        continue
      }
    }

    if (visit.depth >= MAX_DEPTH || bytes < MIN_TEXT_BYTES) {
      continue
    }
    for (const child of Array.from(element.children)) {
      queue.push({ element: child, depth: visit.depth + 1, parentBytes: nextParentBytes })
    }
  }
  return { url, candidates: dedupeSelectorCandidates(candidates) }
}

function candidateRank(selector: string): number {
  if (selector.includes("#") || selector.startsWith("#")) {
    return 0
  }
  if (selector.includes("[data-testid=")) {
    return 1
  }
  if (selector.includes("[role=")) {
    return 2
  }
  if (selector.includes("[aria-label=")) {
    return 3
  }
  return 4
}

/** EN: Keep one selector per captured sample. Prefer short, stable selectors. */
export function dedupeSelectorCandidates(
  candidates: readonly SnapshotSelectorCandidate[]
): SnapshotSelectorCandidate[] {
  const bestBySample = new Map<string, SnapshotSelectorCandidate>()
  for (const candidate of candidates) {
    const key = `${candidate.bytes}:${candidate.sample}`
    const current = bestBySample.get(key)
    if (current === undefined) {
      bestBySample.set(key, candidate)
      continue
    }
    const rank = candidateRank(candidate.selector)
    const currentRank = candidateRank(current.selector)
    if (rank < currentRank) {
      bestBySample.set(key, candidate)
      continue
    }
    if (rank === currentRank && candidate.selector.length < current.selector.length) {
      bestBySample.set(key, candidate)
    }
  }
  const kept = new Set(bestBySample.values())
  return candidates.filter((candidate) => kept.has(candidate))
}
