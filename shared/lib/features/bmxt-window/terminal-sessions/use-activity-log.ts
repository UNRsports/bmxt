import { useEffect, useRef } from "react"
import { wasmLogLevelVisible } from "../../bmxt-core/wasm-host.ts"
import type { LogChannel } from "../../command-line/command-output.ts"
import { routeActivityLine } from "../../security/activity/activity-log.ts"
import { formatActivityLine } from "../../security/activity/format-activity.ts"
import { subscribeSecurityActivity } from "../../security/index.ts"
import type { UiLocale } from "../../setting/locale"
import type { LogLevel } from "../../setting/log-level.ts"

type LogSink = (lines: string[], channel?: LogChannel) => void

/**
 * EN: Writes what BMXt-gate received and decided into the active session (todo §49). Entries
 *     below `logLevel` are only archived (todo §50). Entries exist only once WASM has run.
 */
export function useActivityLog(
  append: LogSink,
  archiveOnly: LogSink,
  locale: UiLocale,
  logLevel: LogLevel
): void {
  const localeRef = useRef(locale)
  const logLevelRef = useRef(logLevel)
  useEffect(() => {
    localeRef.current = locale
  }, [locale])
  useEffect(() => {
    logLevelRef.current = logLevel
  }, [logLevel])
  useEffect(() => {
    return subscribeSecurityActivity((entry) => {
      const line = formatActivityLine(entry, localeRef.current)
      if (line !== null) {
        routeActivityLine(entry, line, logLevelRef.current, wasmLogLevelVisible, append, archiveOnly)
      }
    })
  }, [append, archiveOnly])
}
