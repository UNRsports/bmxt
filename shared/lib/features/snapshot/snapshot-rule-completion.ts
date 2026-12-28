import { resolveActiveCommandSegment } from "../command-line/compound/active-segment.ts"
import { wordBounds } from "../format/word-bounds.ts"

export type SnapshotRuleCompletionZone = {
  tokenStart: number
  tokenEnd: number
  prefix: string
  /** EN: `matching` lists rules for the target tab; `all` lists every rule; `flag` offers `--rule`. */
  kind: "matching" | "all" | "flag"
  tabId?: string
}

/** EN: The value slot after `snapshot -save|-watch … --rule` or `-rule-delete --id`. */
export function snapshotRuleCompletionZone(line: string, cursor: number): SnapshotRuleCompletionZone | null {
  const active = resolveActiveCommandSegment(line, cursor)
  const segment = line.slice(active.segmentStart, active.segmentEnd)
  const local = active.localCursor
  if (local < 0 || local > segment.length) {
    return null
  }
  const [l, r] = wordBounds(segment, local)
  const left = segment.slice(0, l).trim()
  const tokens = left.length > 0 ? left.split(/\s+/) : []
  if (tokens.length < 3 || tokens[0]!.toLowerCase() !== "snapshot") {
    return null
  }
  const span = {
    tokenStart: active.segmentStart + l,
    tokenEnd: active.segmentStart + r,
    prefix: segment.slice(l, local)
  }
  const sub = tokens[1]!.toLowerCase()
  const last = tokens[tokens.length - 1]
  if (sub === "-rule-delete" && tokens.length === 3 && last === "--id") {
    return { ...span, kind: "all" }
  }
  if (sub !== "-save" && sub !== "-watch") {
    return null
  }
  if (tokens.length === 3 && /^\d+$/.test(last!) && "--rule".startsWith(span.prefix)) {
    return { ...span, kind: "flag" }
  }
  if (last !== "--rule") {
    return null
  }
  if (tokens.length === 3) {
    return { ...span, kind: "matching" }
  }
  if (tokens.length === 4 && /^\d+$/.test(tokens[2]!)) {
    return { ...span, kind: "matching", tabId: tokens[2]! }
  }
  return null
}
