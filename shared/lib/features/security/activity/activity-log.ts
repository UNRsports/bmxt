/**
 * EN: Activity entries BMXt-gate hands to the prompt log (todo §49). Rust (`bmxt_gate::activity`)
 *     decides what is recorded; this checks the shape and delivers entries to the window's log.
 * JA: BMXt-gate がプロンプトのログへ渡す活動記録（todo §49）。記録内容は Rust が決め、ここは形を
 *     確かめて窓のログへ届けるだけ。
 */

import { decodeLogLine, type LogChannel } from "../../command-line/command-output.ts"
import { senderLabelOf } from "../gate/sender-label.ts"

export type ActivityEntry = {
  key: string
  /** EN: Severity token from Rust (todo §50); compared only by Rust. */
  level: string
  sender: string
  request: string
  detail: string
  failed: boolean
}

export type ActivityListener = (entry: ActivityEntry) => void

export type ActivityHub = {
  publish(raw: unknown): void
  subscribe(listener: ActivityListener): () => void
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function createActivityHub(): ActivityHub {
  // EN: Entries that carry no name (replies, traffic) reuse the last one Rust gave for that peer.
  const names = new Map<string, string>()
  let listener: ActivityListener | null = null
  let waiting: ActivityEntry[] = []

  function decode(raw: unknown): ActivityEntry | null {
    if (!isObject(raw) || !isObject(raw.params)) {
      return null
    }
    const { request, detail } = raw.params
    if (
      typeof raw.key !== "string" ||
      typeof raw.level !== "string" ||
      typeof raw.from !== "string" ||
      typeof request !== "string" ||
      typeof detail !== "string" ||
      typeof raw.failed !== "boolean"
    ) {
      return null
    }
    if (typeof raw.displayName === "string" && raw.displayName.length > 0) {
      names.set(raw.from, raw.displayName)
    }
    return {
      key: raw.key,
      level: raw.level,
      sender: senderLabelOf(names.get(raw.from) ?? null, raw.from),
      request,
      detail,
      failed: raw.failed
    }
  }

  return {
    publish(raw) {
      const entry = decode(raw)
      if (entry === null) {
        return
      }
      if (listener === null) {
        waiting.push(entry)
        return
      }
      listener(entry)
    },
    subscribe(next) {
      listener = next
      const backlog = waiting
      waiting = []
      for (const entry of backlog) {
        next(entry)
      }
      return () => {
        if (listener === next) {
          listener = null
        }
      }
    }
  }
}

/** EN: The fixed head keeps sender text from looking like a typed command. */
const ACTIVITY_PREFIX = "[sync] "

/**
 * EN: One activity entry as a prompt log line; `translate` returns null for an unknown key.
 *     `sender` goes last, so placeholders inside a device name stay literal.
 */
export function activityLine(
  entry: ActivityEntry,
  translate: (key: string, vars: Record<string, string>) => string | null
): string | null {
  const text = translate(entry.key, { request: entry.request, detail: entry.detail, sender: entry.sender })
  return text === null ? null : `${ACTIVITY_PREFIX}${text}`
}

/**
 * EN: Writes one formatted entry: shown and archived when Rust says it reaches the threshold,
 *     archived only otherwise (todo §50).
 */
export function routeActivityLine(
  entry: ActivityEntry,
  line: string,
  threshold: string,
  visible: (level: string, threshold: string) => boolean,
  show: (lines: string[], channel: LogChannel) => void,
  archiveOnly: (lines: string[], channel: LogChannel) => void
): void {
  const channel: LogChannel = entry.failed ? "stderr" : "stdout"
  if (visible(entry.level, threshold)) {
    show([line], channel)
    return
  }
  archiveOnly([line], channel)
}

/** EN: True while nothing but activity lines is in the log (the welcome text stays). */
export function hasOnlyActivityLines(lines: readonly string[]): boolean {
  for (const line of lines) {
    if (!decodeLogLine(line).text.startsWith(ACTIVITY_PREFIX)) {
      return false
    }
  }
  return true
}
