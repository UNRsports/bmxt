export type SearchArrowRightTarget = "detail" | "destination" | "snapshot-action" | "none"

export type SearchArrowRightTargetInput = {
  tabOpen: boolean
  offersDestination: boolean
  offersSnapshotActions: boolean
  hasDetailHits: boolean
  fromDetailView: boolean
}

/**
 * EN: Where `→` goes from search picker results or detail.
 * JA: snapshot 行は開き方の選択へ。該当タブが開いていなければ開き先へ。開いていれば結果一覧からのみ詳細へ。
 */
export function resolveSearchArrowRightTarget(
  input: SearchArrowRightTargetInput
): SearchArrowRightTarget {
  if (input.offersSnapshotActions) {
    return "snapshot-action"
  }
  if (!input.tabOpen && input.offersDestination) {
    return "destination"
  }
  if (!input.fromDetailView && input.tabOpen && input.hasDetailHits) {
    return "detail"
  }
  return "none"
}
