/** Shorten titles for terminal / picker labels (shared SW + UI). */

import { clipUtf8, exceedsUtf8Bytes } from "./utf8-text.ts"
import { tCommon } from "../setting/i18n/ns/common"
import { getRunLocale } from "../setting/i18n/run-locale"
import type { UiLocale } from "../setting/locale"

const DISPLAY_TITLE_MAX_BYTES = 288

export function displayTitle(
  raw: string | undefined | null,
  locale: UiLocale = getRunLocale()
): string {
  const trimmed = (raw || "").trim().replace(/\s+/g, " ")
  if (!trimmed) {
    return tCommon("common.untitled", locale)
  }
  if (!exceedsUtf8Bytes(trimmed, DISPLAY_TITLE_MAX_BYTES)) {
    return trimmed
  }
  return `${clipUtf8(trimmed, DISPLAY_TITLE_MAX_BYTES)}…`
}
