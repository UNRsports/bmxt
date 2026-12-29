/** EN: Translates an activity entry for the prompt log (todo §49). */

import { isSecurityMessageKey, tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { activityLine, type ActivityEntry } from "./activity-log.ts"

export function formatActivityLine(entry: ActivityEntry, locale: UiLocale): string | null {
  return activityLine(entry, (key, vars) => (isSecurityMessageKey(key) ? tSecurity(key, locale, vars) : null))
}
