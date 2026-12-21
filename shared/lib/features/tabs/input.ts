/** EN: Parse `tab -list` tokens (`-url`). */

import { resolveActiveCommandSegment } from "../command-line/compound/active-segment.ts"
import { listSecondTokenCandidatesByCommand } from "../builtin-commands/command-subcommands.gen"
import { matchCandidates } from "../command-line/ime-token-match.ts"
import { optionTokenZoneAfterLead } from "../command-line/option-token-zone"
import { parseTabsListLine } from "../command-line/list-commands/list-line-match.ts"

export type { TabsListLineOptions } from "../command-line/list-commands/list-line-match.ts"
export { parseTabsListLine } from "../command-line/list-commands/list-line-match.ts"

const TABS_LIST_PREFIX_RE = /^\s*tab\s+-list\b/i

const TABS_EXIT_LIST_RE = /^\s*tab\s+-exit\s+-list\s*$/i

const GROUP_NEW_INTERACTIVE_RE = /^\s*group\s+new\s*$/i

const TABS_MOVE_URL_PREFIX_RE = /^\s*tab\s+-moveurl\s*/i

const TABS_OPTION_LEAD_RE = /^\s*tab\s+/i

const TABS_LIST_LEAD_RE = /^\s*tab\s+-list\s+/i

/** EN: True when the line starts with `tab -list` (before option validation). */
export function isTabsListLine(trimmed: string): boolean {
  return TABS_LIST_PREFIX_RE.test(trimmed.trim())
}

/** `tab -exit -list` — close tab picker in this pane (full line must match). */
export function parseTabsExitListLine(trimmed: string): boolean {
  return TABS_EXIT_LIST_RE.test(trimmed.trim())
}

/** Line is exactly `group new` (interactive new tab group UI). */
export function parseGroupNewInteractiveLine(trimmed: string): boolean {
  return GROUP_NEW_INTERACTIVE_RE.test(trimmed.trim())
}

export function tabsOptionCompletionZone(
  line: string,
  cursor: number
): { optionStart: number; prefix: string; optionEnd: number } | null {
  return optionTokenZoneAfterLead(line, cursor, TABS_OPTION_LEAD_RE)
}

/** EN: Tab zone after `tab -list ` for third-token completion (`-url`). */
export function tabsListOptionCompletionZone(
  line: string,
  cursor: number
): { optionStart: number; prefix: string; optionEnd: number } | null {
  return optionTokenZoneAfterLead(line, cursor, TABS_LIST_LEAD_RE)
}

export function listTabsOptionCandidates(prefix: string): string[] {
  return listSecondTokenCandidatesByCommand("tab", prefix)
}

export function listTabsListThirdTokenCandidates(prefix: string): string[] {
  const tokens = ["-url"]
  return matchCandidates(tokens, prefix, "contains")
}

function urlTokenEnd(line: string, urlStart: number): number {
  const after = line.slice(urlStart)
  const mTok = /^[^\s]*/.exec(after)
  const tokenLen = mTok?.[0]?.length ?? 0
  return urlStart + tokenLen
}

/**
 * When the cursor is in the URL token after `tab -moveurl`, return indices and prefix for filtering.
 * Returns null if not in move-URL completion zone.
 */
export function tabsMoveUrlCompletionZone(
  line: string,
  cursor: number
): { urlStart: number; prefix: string; tokenEnd: number } | null {
  const active = resolveActiveCommandSegment(line, cursor)
  const segmentLine = line.slice(active.segmentStart, active.segmentEnd)
  const localCursor = active.localCursor
  const m = TABS_MOVE_URL_PREFIX_RE.exec(segmentLine)
  if (!m) {
    return null
  }
  const urlStartLocal = m.index + m[0].length
  if (localCursor < urlStartLocal) {
    return null
  }
  const urlStart = active.segmentStart + urlStartLocal
  const tokenEnd = urlTokenEnd(line, urlStart)
  if (localCursor > tokenEnd - active.segmentStart) {
    return null
  }
  const prefix = line.slice(urlStart, cursor)
  if (/\s/.test(prefix)) {
    return null
  }
  return { urlStart, prefix, tokenEnd }
}

/** Distinct http(s) tab URLs, sorted; filtered by `prefix` when non-empty. */
export async function listTabsMoveUrlCandidates(prefix: string): Promise<string[]> {
  const tabs = await chrome.tabs.query({})
  const set = new Set<string>()
  for (const t of tabs) {
    const u = t.url
    if (!u || (!u.startsWith("http://") && !u.startsWith("https://"))) {
      continue
    }
    set.add(u)
  }
  const all = [...set].sort()
  if (!prefix) {
    return all
  }
  return matchCandidates(all, prefix, "contains")
}
