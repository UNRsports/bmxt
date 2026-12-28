import { ensurePageContentScript } from "../page-scripting/ensure-content-script"
import type { SnapshotRuleSelection } from "./snapshot-rule-types.ts"
import { SNAPSHOT_WATCH_CAPTURE_MAX_BYTES } from "./snapshot-spec.gen.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"
import {
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotWatchPageFacts,
  type SnapshotWatchProbeMessage
} from "./snapshot-watch-message.ts"

export async function probeSnapshotWatchTab(
  tabId: number,
  rule?: SnapshotRuleSelection
): Promise<SnapshotWatchPageFacts | null> {
  const ready = await ensurePageContentScript(tabId)
  if (ready) {
    try {
      const message: SnapshotWatchProbeMessage = {
        channel: SNAPSHOT_WATCH_CHANNEL,
        op: "probe",
        maxBytes: SNAPSHOT_WATCH_CAPTURE_MAX_BYTES,
        rule
      }
      const response = await chrome.tabs.sendMessage(tabId, message)
      if (isSnapshotWatchPageFacts(response)) {
        return response
      }
    } catch {
      return null
    }
  }
  return null
}
