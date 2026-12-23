import { classifyPipeConsumer } from "./classify.ts"
import {
  PAGE_OPEN_TAB_ACTION_ACCEPTS_KINDS,
  runPageOpenTabActionFromStream
} from "./page-open-tab-action.ts"
import type { PipeConsumerEntry } from "./types.ts"
import { segmentFailure } from "../../compound/classify-outcome.ts"
import { tPipe } from "../../../setting/i18n/ns/pipe.ts"

export function isTabPinPipeConsumer(segment: string): boolean {
  return classifyPipeConsumer(segment)?.id === "tab-pin"
}

/**
 * EN: `… | tab -pin-on|-pin-off [--device <id>]` → one `tab -pin-* <tabId>` line per stdin tab.
 * JA: stdin のタブごとに `tab -pin-* <tabId>` 行を実行する。
 */
export const tabPinPipeConsumer: PipeConsumerEntry = {
  id: "tab-pin",
  match: isTabPinPipeConsumer,
  acceptsKinds: PAGE_OPEN_TAB_ACTION_ACCEPTS_KINDS,
  run: async (stream, deps, locale, segment, _context) => {
    const classified = classifyPipeConsumer(segment)
    if (classified === null || classified.id !== "tab-pin") {
      return segmentFailure("runtime", [tPipe("pipe.tabPin.noTabs", locale)])
    }
    const head = classified.pinned ? "tab -pin-on" : "tab -pin-off"
    const deviceSuffix =
      classified.deviceId.length > 0 ? ` --device ${classified.deviceId}` : ""
    return runPageOpenTabActionFromStream(stream, deps, locale, {
      id: "tab-pin",
      commandName: "tab",
      match: isTabPinPipeConsumer,
      noTabsKey: "pipe.tabPin.noTabs",
      formatSegment: (tabId) => `${head} ${tabId}${deviceSuffix}`
    })
  }
}
