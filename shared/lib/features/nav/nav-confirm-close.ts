import { parseAppearanceResetConfirmAnswer } from "../setting/parse-appearance-reset-confirm.ts"

export type NavConfirmCloseTarget = "tab" | "window"

export type NavConfirmClosePending = {
  target: NavConfirmCloseTarget
}

export function parseNavConfirmCloseAnswer(
  trimmed: string
): "yes" | "no" | "invalid" {
  return parseAppearanceResetConfirmAnswer(trimmed)
}
