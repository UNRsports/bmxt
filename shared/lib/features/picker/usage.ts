import type { DispatchMsg } from "../dispatch/effect-types.ts"
import { expandDispatchMsgs } from "../bmxt-core/expand-msgs.ts"
import type { UiLocale } from "../setting/locale.ts"

const PICKER_USAGE_MSGS: DispatchMsg[] = [
  { key: "cmd.picker.usage.line1" },
  { key: "cmd.picker.usage.line2" },
  { key: "cmd.picker.usage.line3" },
  { key: "cmd.picker.usage.line4" }
]

/** EN: Usage lines when host needs picker usage without re-running WASM (Chrome path). */
export function pickerUsageLines(locale: UiLocale): string[] {
  return expandDispatchMsgs(PICKER_USAGE_MSGS, locale)
}

export function pickerMixedKindsLines(locale: UiLocale): string[] {
  return expandDispatchMsgs([{ key: "cmd.picker.error.mixedKinds" }], locale)
}

export function pickerEmptyLines(locale: UiLocale): string[] {
  return expandDispatchMsgs([{ key: "cmd.picker.error.empty" }], locale)
}
