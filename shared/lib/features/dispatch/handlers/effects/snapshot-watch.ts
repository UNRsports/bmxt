import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { resolveSnapshotTargetTab } from "../../../snapshot/snapshot-resolve-tab"
import {
  listSnapshotWatchEntries,
  startSnapshotWatchForTab,
  stopSnapshotWatch
} from "../../../snapshot/snapshot-watch-runtime.ts"
import { normalizeSnapshotWatchUrl } from "../../../snapshot/snapshot-watch-url.ts"
import { httpHostDeniedLines } from "../../../setting/i18n"
import { getRunLocale } from "../../../setting/i18n/run-locale"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "snapshot_watch" }>

export async function applySnapshotWatchEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const op = e.op.trim()
  if (op === "list") {
    const entries = await listSnapshotWatchEntries()
    if (entries.length === 0) {
      return [effectT(ctx, "effect.snapshotWatch.listEmpty", {})]
    }
    return entries.map((entry) => {
      if (entry.capped) {
        return effectT(ctx, "effect.snapshotWatch.listRowCapped", {
          url: entry.url,
          capture: entry.capture,
          path: entry.fileName
        })
      }
      return effectT(ctx, "effect.snapshotWatch.listRow", {
        url: entry.url,
        capture: entry.capture,
        path: entry.fileName
      })
    })
  }

  if (op === "unwatch") {
    const url = e.url.trim()
    if (url.length > 0) {
      const normalized = normalizeSnapshotWatchUrl(url)
      if (!normalized) {
        return [effectT(ctx, "effect.snapshotWatch.badUrl", { url })]
      }
      const stopped = await stopSnapshotWatch({ url: normalized })
      if (stopped.ok === false) {
        return [effectT(ctx, "effect.snapshotWatch.notWatching", { url: normalized })]
      }
      return [effectT(ctx, "effect.snapshotWatch.unwatched", { url: stopped.url })]
    }
    const tabIdRaw = e.tab_id > 0 ? String(e.tab_id) : undefined
    const tab = await resolveSnapshotTargetTab(tabIdRaw, {})
    if (!tab || tab.id === undefined) {
      return [effectT(ctx, "effect.snapshotWatch.noTab", {})]
    }
    const stopped = await stopSnapshotWatch({ tabId: tab.id })
    if (stopped.ok === false) {
      return [effectT(ctx, "effect.snapshotWatch.notWatching", { url: tab.url ?? "" })]
    }
    return [effectT(ctx, "effect.snapshotWatch.unwatched", { url: stopped.url })]
  }

  if (op !== "watch") {
    return [effectT(ctx, "effect.snapshotWatch.rejected", {})]
  }

  const tabIdRaw = e.tab_id > 0 ? String(e.tab_id) : undefined
  const tab = await resolveSnapshotTargetTab(tabIdRaw, {})
  if (!tab || tab.id === undefined) {
    return [effectT(ctx, "effect.snapshotWatch.noTab", {})]
  }
  const started = await startSnapshotWatchForTab(tab.id)
  if (started.ok === false) {
    if (started.reason === "host_denied") {
      return httpHostDeniedLines(ctx.uiLocale ?? getRunLocale())
    }
    if (started.reason === "not_scriptable") {
      return [effectT(ctx, "effect.snapshotWatch.notScriptable", { url: tab.url ?? "" })]
    }
    if (started.reason === "limit") {
      return [effectT(ctx, "effect.snapshotWatch.limit", {})]
    }
    if (started.reason === "capped") {
      return [effectT(ctx, "effect.snapshotWatch.capped", {})]
    }
    return [effectT(ctx, "effect.snapshotWatch.failed", { reason: started.reason })]
  }
  const lines = [
    effectT(ctx, "effect.snapshotWatch.watching", {
      url: started.url,
      capture: started.capture,
      path: started.fileName
    })
  ]
  if (started.mirrorWriteFailed) {
    const detail = started.mirrorError?.trim() ?? ""
    if (detail.length > 0) {
      lines.push(effectT(ctx, "effect.snapshotWatch.mirrorFailedDetail", { detail }))
    } else {
      lines.push(effectT(ctx, "effect.snapshotWatch.mirrorFailed", {}))
    }
  }
  return lines
}
