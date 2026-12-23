/**
 * EN: Prompt candidate zones for `nav -enter --device <id> --tab <tabId>` (remote nav).
 *     `--device` / `--tab` themselves at the first option slot come from WASM `complete`
 *     (manifest trailingTokens); this module covers the value slots and the second flag.
 * JA: `nav -enter --device <id> --tab <tabId>` の候補スロット。最初のオプション位置の
 *     `--device` / `--tab` は WASM `complete`（manifest trailingTokens）が出し、ここでは値と 2 個目のフラグを扱う。
 */

import { resolveActiveCommandSegment } from "../command-line/compound/active-segment.ts"
import { wordBounds } from "../format/word-bounds.ts"
import type { CompatAdvert } from "../sync/compat/types.ts"

export const NAV_ENTER_REMOTE_FLAGS = ["--device", "--tab"] as const

type NavEnterRemoteFlag = (typeof NAV_ENTER_REMOTE_FLAGS)[number]

type ZoneSpan = {
  tokenStart: number
  tokenEnd: number
  prefix: string
}

export type NavEnterRemoteCompletionZone =
  | (ZoneSpan & { kind: "device" })
  | (ZoneSpan & { kind: "tab"; deviceId: string })
  | (ZoneSpan & { kind: "flag"; flags: NavEnterRemoteFlag[] })

function isRemoteFlag(token: string): token is NavEnterRemoteFlag {
  return token === "--device" || token === "--tab"
}

/**
 * EN: Resolve the remote-nav slot under `cursor`, or null when the caret is elsewhere.
 *     Only `--device` / `--tab` pairs are recognised after `nav -enter`; anything else → null.
 */
export function navEnterRemoteCompletionZone(
  line: string,
  cursor: number
): NavEnterRemoteCompletionZone | null {
  const active = resolveActiveCommandSegment(line, cursor)
  const segment = line.slice(active.segmentStart, active.segmentEnd)
  const local = active.localCursor
  if (local < 0 || local > segment.length) {
    return null
  }
  const [l, r] = wordBounds(segment, local)
  const left = segment.slice(0, l).trim()
  const tokensBefore = left.length > 0 ? left.split(/\s+/) : []
  if (tokensBefore.length < 2) {
    return null
  }
  // EN: `nav` has no short first-token alias in the registry.
  if (tokensBefore[0]!.toLowerCase() !== "nav") {
    return null
  }
  if (tokensBefore[1]!.toLowerCase() !== "-enter") {
    return null
  }

  const span: ZoneSpan = {
    tokenStart: active.segmentStart + l,
    tokenEnd: active.segmentStart + r,
    prefix: segment.slice(l, local)
  }

  const args = tokensBefore.slice(2)
  const used = new Set<NavEnterRemoteFlag>()
  let deviceId: string | null = null
  let i = 0
  while (i < args.length) {
    const flag = args[i]!.toLowerCase()
    if (!isRemoteFlag(flag)) {
      return null
    }
    if (used.has(flag)) {
      return null
    }
    used.add(flag)
    if (i + 1 >= args.length) {
      if (flag === "--device") {
        return { ...span, kind: "device" }
      }
      if (deviceId === null) {
        return null
      }
      return { ...span, kind: "tab", deviceId }
    }
    if (flag === "--device") {
      deviceId = args[i + 1]!
    }
    i += 2
  }

  // EN: First option slot (`nav -enter |`) is WASM-owned; only offer the remaining flag after a pair.
  if (args.length === 0) {
    return null
  }
  const remaining = NAV_ENTER_REMOTE_FLAGS.filter((f) => !used.has(f))
  const needle = span.prefix.toLowerCase()
  const flags = remaining.filter((f) => f.includes(needle))
  if (flags.length === 0) {
    return null
  }
  return { ...span, kind: "flag", flags }
}

/**
 * EN: Hide peers that advertised capabilities without `nav_remote_accept` (`sync -remote-nav --off`).
 *     Unknown capabilities (legacy peer / not yet announced) stay visible.
 */
export function peerOffersRemoteNav(advert: CompatAdvert | null): boolean {
  if (advert === null) {
    return true
  }
  const caps = advert.capabilities
  if (caps === null || caps === undefined) {
    return true
  }
  return caps.includes("nav_remote_accept")
}

export type NavEnterRemoteTabRow = {
  tabId: number
  title: string
  url: string | null
}

export type NavEnterRemoteTabCandidate = {
  insertToken: string
  title: string
  detail: string | undefined
}

/**
 * EN: Remote tab rows → picker candidates. Drops tabs whose known URL is not https
 *     (nav cannot script them); filters by id / title / URL contains.
 */
export function buildNavEnterRemoteTabCandidates(
  rows: readonly NavEnterRemoteTabRow[],
  prefix: string
): NavEnterRemoteTabCandidate[] {
  const needle = prefix.trim().toLowerCase()
  const out: NavEnterRemoteTabCandidate[] = []
  for (const row of rows) {
    if (!Number.isSafeInteger(row.tabId) || row.tabId < 0) {
      continue
    }
    if (row.url !== null && !row.url.toLowerCase().startsWith("https://")) {
      continue
    }
    const id = String(row.tabId)
    if (needle.length > 0) {
      const hit =
        id.includes(needle) ||
        row.title.toLowerCase().includes(needle) ||
        (row.url !== null && row.url.toLowerCase().includes(needle))
      if (!hit) {
        continue
      }
    }
    out.push({
      insertToken: id,
      title: row.title.length > 0 ? row.title : id,
      detail: row.url ?? undefined
    })
  }
  return out
}
