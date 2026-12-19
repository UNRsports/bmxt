export type CandidateMatchMode = "prefix" | "contains"

function optionTokenBody(token: string): string {
  return token.replace(/^-+/, "")
}

/**
 * EN: True when `prefix` still narrows at least one option-like candidate
 * (`pi` → `--picker`, `-p` → `--page`, `--hi` → `--history`).
 * Bare letters prefer option-name prefixes so `p` does not match `--snapshot`.
 */
export function matchesOptionTokenFilter(
  candidates: readonly string[],
  prefix: string
): boolean {
  const t = prefix.trim().toLowerCase()
  if (t.length === 0) {
    return false
  }
  const tBody = optionTokenBody(t)
  for (const candidate of candidates) {
    const c = candidate.toLowerCase()
    const cBody = optionTokenBody(c)
    if (t.startsWith("-")) {
      if (c.startsWith(t)) {
        return true
      }
      if (tBody.length > 0 && cBody.startsWith(tBody)) {
        return true
      }
      continue
    }
    if (cBody.startsWith(tBody)) {
      return true
    }
    if (tBody.length >= 2 && (c.includes(t) || cBody.includes(tBody))) {
      return true
    }
  }
  return false
}

/** EN: Whole-token prefix (`fg` for `f`). */
export const CANDIDATE_MATCH_RANK_PREFIX = 0
/** EN: Option body / pipe consumer name prefix (`-enter` for `en`, `| browse` for `b`). */
export const CANDIDATE_MATCH_RANK_BODY_PREFIX = 1
/** EN: Substring anywhere (`prompt-fire` for `f`). */
export const CANDIDATE_MATCH_RANK_SUBSTRING = 2

/**
 * EN: Contains-match rank for one candidate (lower = better), or null when `prefix` is absent.
 *     Dash needles never match pipe tokens (`| browse`) and only substring-match literally.
 * JA: 部分一致の順位（小さいほど優先）。不一致は null。`-` 始まりはパイプ候補に当てない。
 */
export function candidateMatchRank(candidate: string, prefix: string): number | null {
  const p = prefix.toLowerCase()
  if (p.length === 0) {
    return CANDIDATE_MATCH_RANK_PREFIX
  }
  const cl = candidate.toLowerCase()
  if (cl.startsWith(p)) {
    return CANDIDATE_MATCH_RANK_PREFIX
  }
  const isPipeToken = cl.startsWith("|")
  if (isPipeToken && p.startsWith("-")) {
    return null
  }
  const pBody = optionTokenBody(p)
  const body = isPipeToken ? cl.replace(/^\|\s*/, "") : optionTokenBody(cl)
  const pName = isPipeToken ? p.replace(/^\|\s*/, "") : pBody
  if (pName.length > 0 && body.startsWith(pName)) {
    return CANDIDATE_MATCH_RANK_BODY_PREFIX
  }
  if (cl.includes(p)) {
    return CANDIDATE_MATCH_RANK_SUBSTRING
  }
  if (!p.startsWith("-") && pName.length > 0 && body.includes(pName)) {
    return CANDIDATE_MATCH_RANK_SUBSTRING
  }
  return null
}

/**
 * EN: Stable-sort by `candidateMatchRank` (prefix hits first; original order kept within a rank).
 * JA: 一致順位で安定ソート（先頭一致を上へ。同順位内は元の並びを維持）。
 */
export function sortCandidatesByMatchRank(
  candidates: readonly string[],
  prefix: string
): string[] {
  if (prefix.length === 0) {
    return [...candidates]
  }
  const ranked = candidates.map((candidate, index) => {
    const rank = candidateMatchRank(candidate, prefix)
    return {
      candidate,
      index,
      rank: rank === null ? Number.MAX_SAFE_INTEGER : rank
    }
  })
  ranked.sort((a, b) => {
    if (a.rank !== b.rank) {
      return a.rank - b.rank
    }
    return a.index - b.index
  })
  return ranked.map((row) => row.candidate)
}

export function matchCandidates(
  candidates: readonly string[],
  prefix: string,
  mode: CandidateMatchMode
): string[] {
  if (!prefix) {
    return [...candidates]
  }
  const p = prefix.toLowerCase()
  const pBody = optionTokenBody(p)
  if (mode === "contains") {
    const hits = candidates.filter((c) => candidateMatchRank(c, prefix) !== null)
    return sortCandidatesByMatchRank(hits, prefix)
  }
  return candidates.filter((c) => {
    const cl = c.toLowerCase()
    if (cl.startsWith(p)) {
      return true
    }
    if (pBody.length > 0 && optionTokenBody(cl).startsWith(pBody)) {
      return true
    }
    return false
  })
}

/**
 * EN: Filter manifest third-token candidates while the picker menu is open (contains) or closed (prefix).
 * JA: 第三トークン候補を prefix / contains で絞り込む。
 */
export function pickThirdTokenCandidates(
  allThird: readonly string[],
  prefix: string,
  matchMode: CandidateMatchMode,
  useFullCandidateList: boolean,
  filterMode: CandidateMatchMode = matchMode
): string[] {
  if (allThird.length === 0) {
    return []
  }
  const rawThird = useFullCandidateList
    ? allThird
    : matchCandidates(allThird, prefix, "prefix")
  return matchCandidates(rawThird, prefix, filterMode)
}

/**
 * EN: Resolve filter flags for option-token menus (`--picker`, scopes, flags).
 * Partial bodies (`pi`) use contains against the full candidate list.
 */
export function resolveOptionTokenFilterModes(
  candidates: readonly string[],
  prefix: string,
  matchMode: CandidateMatchMode
): { useFullCandidateList: boolean; filterMode: CandidateMatchMode } {
  const useFullCandidateList =
    matchMode === "contains" || matchesOptionTokenFilter(candidates, prefix)
  let filterMode: CandidateMatchMode = matchMode
  if (useFullCandidateList && !prefix.startsWith("-")) {
    filterMode = "contains"
  }
  return { useFullCandidateList, filterMode }
}
