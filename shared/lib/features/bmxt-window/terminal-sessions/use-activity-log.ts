import { useEffect, useRef } from "react"
import type { LogChannel } from "../../command-line/command-output.ts"
import { formatActivityLine } from "../../security/activity/format-activity.ts"
import { subscribeSecurityActivity } from "../../security/index.ts"
import type { UiLocale } from "../../setting/locale"

/** EN: Writes what BMXt-gate received and decided into the active session (todo §49). */
export function useActivityLog(
  append: (lines: string[], channel?: LogChannel) => void,
  locale: UiLocale
): void {
  const localeRef = useRef(locale)
  useEffect(() => {
    localeRef.current = locale
  }, [locale])
  useEffect(() => {
    return subscribeSecurityActivity((entry) => {
      const line = formatActivityLine(entry, localeRef.current)
      if (line !== null) {
        append([line], entry.failed ? "stderr" : "stdout")
      }
    })
  }, [append])
}
