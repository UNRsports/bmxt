/**
 * EN: Localized error strings for chrome-tab-groups (UI hosts only).
 * JA: chrome-tab-groups 向けローカライズエラー文（UI ホスト専用）。
 */

import { tTabs } from "../../setting/i18n/ns/tabs.ts"
import type { UiLocale } from "../../setting/locale.ts"
import type { ChromeTabGroupErrorMessages } from "./chrome-tab-groups.ts"

export function chromeTabGroupMessages(locale: UiLocale): ChromeTabGroupErrorMessages {
  return {
    windowOpenFailed: tTabs("tabs.picker.error.createGroup.windowOpenFailed", locale),
    tabIdMissing: tTabs("tabs.picker.error.createGroup.tabIdMissing", locale)
  }
}
