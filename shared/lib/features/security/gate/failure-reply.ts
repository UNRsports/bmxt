/**
 * EN: `ok: false` reply for a request the gate refused (deny / hold denied / expired / rejected).
 * JA: gate が受け付けなかった要求への `ok: false` 応答。
 */

import { bytesToBase64Url, randomBytes } from "../../sync/crypto/bytes.ts"
import type { SyncBusCommand } from "../../sync/types.ts"

/** EN: Stable detail tokens the sender maps to guidance (`peer-failure-tokens.ts`, CLI). */
export const HOLD_DENIED_DETAIL = "hold_denied"
export const HOLD_EXPIRED_DETAIL = "hold_expired"
export const HOLD_REJECTED_DETAIL = "hold_rejected"
export const SECURITY_INVALID_REASON_DETAIL = "security_invalid_reason"

/** EN: `null` when the request type has no failure reply (e.g. `ping`) — the gate then drops it. */
export function buildFailureReply(
  request: SyncBusCommand,
  selfId: string,
  detail: string
): SyncBusCommand | null {
  const base = {
    id: bytesToBase64Url(randomBytes(8)),
    replyTo: request.id,
    from: selfId,
    ok: false,
    detail
  }
  switch (request.type) {
    case "open_tabs":
      return { type: "open_tabs_result", ...base, openedUrls: [] }
    case "tabs_ops":
      return { type: "tabs_ops_result", ...base }
    case "bookmarks_import":
      return { type: "bookmarks_import_result", ...base, created: 0 }
    case "bookmarks_ops":
      return { type: "bookmarks_ops_result", ...base }
    case "nav_control":
      return { type: "nav_control_result", ...base }
    case "dom_list":
      return { type: "dom_list_result", ...base, lines: [] }
    case "tab_capture":
      return { type: "tab_capture_result", ...base, mime: "", data: "", inventory: "" }
    case "tabs_list":
      return { type: "tabs_list_result", ...base, rows: [] }
    case "search_query":
      return { type: "search_query_result", ...base, hits: [] }
    case "probe_capabilities":
      return { type: "probe_capabilities_result", ...base, lines: [] }
    case "settings_apply":
      return { type: "settings_apply_result", ...base, applied: false }
    default:
      return null
  }
}
