import type { CandidateMatchMode } from "./ime-token-match"

/**
 * EN: Prompt candidate menus — substring (contains) both when opening and while open.
 * JA: プロンプト候補メニュー。開く時も開中も部分一致。
 */
export function incrementalPickerMatchMode(): CandidateMatchMode {
  return "contains"
}
