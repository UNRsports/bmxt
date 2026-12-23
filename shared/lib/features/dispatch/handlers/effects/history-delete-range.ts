import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "history_delete_range" }>

/** EN: Rust (`time_bound`) already read `--from` / `--to` and checked their order; only epoch-ms digits are accepted here. */
function parseEpochMs(raw: string): number | null {
  if (!/^\d{1,16}$/.test(raw)) {
    return null
  }
  const n = Number.parseInt(raw, 10)
  return Number.isSafeInteger(n) ? n : null
}

export async function applyHistoryDeleteRangeEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const startTime = parseEpochMs(e.start_ms)
  const endTime = parseEpochMs(e.end_ms)
  if (startTime === null || endTime === null) {
    return [effectT(ctx, "effect.historyDeleteRange.rejected")]
  }
  try {
    await chrome.history.deleteRange({ startTime, endTime })
    return [
      effectT(ctx, "effect.historyDeleteRange.ok", {
        start: String(startTime),
        end: String(endTime)
      })
    ]
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return [effectT(ctx, "effect.historyDeleteRange.failed", { message })]
  }
}
